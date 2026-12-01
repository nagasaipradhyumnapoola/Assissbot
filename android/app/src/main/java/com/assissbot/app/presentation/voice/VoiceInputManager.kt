package com.assissbot.app.presentation.voice

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import com.assissbot.app.data.remote.SarvamSpeechClient
import com.assissbot.app.data.repository.SettingsRepository
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.math.sqrt

/**
 * Assissbot Voice Engine.
 *
 * Capture → on-device voice-activity detection → transcription → (agent) → synthesis.
 *
 *  - Cloud path (Sarvam Saaras STT / Bulbul TTS) when a Sarvam key is configured and the
 *    network is up. Audio is captured with AudioRecord at 16 kHz; an energy VAD finds the
 *    end of the utterance locally, so only finished utterances are uploaded.
 *  - On-device path (Android SpeechRecognizer + system TTS) otherwise, or automatically
 *    after a cloud failure. Offline availability depends on the user's installed engines.
 *
 * [amplitude] is the REAL microphone level (0..1) for audio-reactive UI — never faked.
 * Speaking is interrupted (barge-in) as soon as listening starts.
 */
@Singleton
class VoiceInputManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val sarvam: SarvamSpeechClient,
    private val settingsRepository: SettingsRepository
) {
    enum class SttState { IDLE, LISTENING, PROCESSING, ERROR }
    enum class Engine { CLOUD, ON_DEVICE }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    // ── Observable state ──────────────────────────────────────────────────────
    private val _sttState = MutableStateFlow(SttState.IDLE)
    val sttState: StateFlow<SttState> = _sttState.asStateFlow()

    private val _amplitude = MutableStateFlow(0f)
    /** Real microphone level, 0..1 (smoothed). */
    val amplitude: StateFlow<Float> = _amplitude.asStateFlow()

    private val _partialTranscript = MutableStateFlow("")
    val partialTranscript: StateFlow<String> = _partialTranscript.asStateFlow()

    private val _isSpeaking = MutableStateFlow(false)
    val isSpeaking: StateFlow<Boolean> = _isSpeaking.asStateFlow()

    private val _engineInUse = MutableStateFlow(Engine.ON_DEVICE)
    /** Which engine handled (or will handle) speech — shown honestly in the UI. */
    val engineInUse: StateFlow<Engine> = _engineInUse.asStateFlow()

    private val _lastError = MutableStateFlow<String?>(null)
    val lastError: StateFlow<String?> = _lastError.asStateFlow()

    /** Language detected in the user's last utterance (e.g. "hi-IN"), used for replies. */
    @Volatile var lastLanguage: String? = null
        private set

    private val _ttsEnabled = MutableStateFlow(true)
    val ttsEnabled: StateFlow<Boolean> = _ttsEnabled.asStateFlow()

    fun setTtsEnabled(enabled: Boolean) {
        _ttsEnabled.value = enabled
        scope.launch { settingsRepository.setSpeakReplies(enabled) }
    }

    // ── External voice trigger (bubble / QS tile) ─────────────────────────────
    private val _voiceTrigger = MutableSharedFlow<Long>(replay = 1)
    val voiceTrigger: SharedFlow<Long> = _voiceTrigger.asSharedFlow()
    fun triggerVoiceStart() { _voiceTrigger.tryEmit(System.currentTimeMillis()) }

    // ── Internals ─────────────────────────────────────────────────────────────
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false
    private var captureJob: Job? = null
    @Volatile private var stopCaptureRequested = false
    private var speakJob: Job? = null
    @Volatile private var audioTrack: AudioTrack? = null
    /** After a cloud failure in this run, use on-device speech until the app restarts. */
    @Volatile private var cloudDisabledForSession = false
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var focusRequest: AudioFocusRequest? = null

    init {
        initTts()
        scope.launch { _ttsEnabled.value = settingsRepository.speakReplies.first() }
    }

    // ═══ Engine selection ═════════════════════════════════════════════════════

    private suspend fun chooseEngine(): Engine {
        val pref = settingsRepository.voiceProvider.first()
        if (pref == "system") return Engine.ON_DEVICE
        val cloudOk = !cloudDisabledForSession && sarvam.hasKey() && isOnline()
        return if (cloudOk) Engine.CLOUD else Engine.ON_DEVICE
    }

    private fun isOnline(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    // ═══ Listening ════════════════════════════════════════════════════════════

    /**
     * Start listening. [onResult] receives the final transcript on the main thread.
     * Any ongoing speech is interrupted first (barge-in).
     */
    fun startListening(onResult: (String) -> Unit) {
        stopSpeaking()
        _lastError.value = null
        _partialTranscript.value = ""
        scope.launch {
            val engine = chooseEngine()
            _engineInUse.value = engine
            withContext(Dispatchers.Main) {
                if (engine == Engine.CLOUD) startCloudCapture(onResult) else startSystemRecognizer(onResult)
            }
        }
    }

    fun stopListening() {
        stopCaptureRequested = true
        recognizer?.stopListening()
        if (captureJob?.isActive != true) {
            _sttState.value = SttState.IDLE
            _amplitude.value = 0f
        }
    }

    // ── Cloud capture: AudioRecord + local VAD → Sarvam Saaras ────────────────

    @SuppressLint("MissingPermission") // RECORD_AUDIO is requested by the UI before listening
    private fun startCloudCapture(onResult: (String) -> Unit) {
        captureJob?.cancel()
        stopCaptureRequested = false
        captureJob = scope.launch(Dispatchers.IO) {
            val minBuf = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            val record = try {
                AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minBuf, FRAME_SAMPLES * 8))
            } catch (e: Exception) {
                fail("Microphone unavailable: ${e.message}"); return@launch
            }
            if (record.state != AudioRecord.STATE_INITIALIZED) {
                record.release(); fail("Microphone permission is needed to listen."); return@launch
            }

            val pcm = ByteArrayOutputStream()
            val preRoll = ArrayDeque<ByteArray>()
            val frame = ShortArray(FRAME_SAMPLES)
            var noiseFloor = 0.0
            var calibrated = 0
            var speechFrames = 0
            var speechStarted = false
            var silenceMs = 0
            var elapsedMs = 0
            var smoothed = 0f

            try {
                record.startRecording()
                _sttState.value = SttState.LISTENING
                while (isActive && !stopCaptureRequested) {
                    val n = record.read(frame, 0, FRAME_SAMPLES)
                    if (n <= 0) continue
                    elapsedMs += FRAME_MS
                    val rms = rms(frame, n)
                    smoothed = 0.6f * smoothed + 0.4f * (rms * 8).toFloat().coerceIn(0f, 1f)
                    _amplitude.value = smoothed

                    val bytes = toBytes(frame, n)
                    if (calibrated < CALIBRATION_FRAMES) {
                        noiseFloor = (noiseFloor * calibrated + rms) / (calibrated + 1); calibrated++
                    }
                    val threshold = maxOf(MIN_THRESHOLD, noiseFloor * 2.5)
                    val voiced = rms > threshold

                    if (!speechStarted) {
                        preRoll.addLast(bytes)
                        while (preRoll.size > PRE_ROLL_FRAMES) preRoll.removeFirst()
                        speechFrames = if (voiced) speechFrames + 1 else 0
                        if (speechFrames >= START_FRAMES) {
                            speechStarted = true
                            preRoll.forEach { pcm.write(it) }
                            preRoll.clear()
                        } else if (elapsedMs > NO_SPEECH_TIMEOUT_MS) {
                            break
                        }
                    } else {
                        pcm.write(bytes)
                        silenceMs = if (voiced) 0 else silenceMs + FRAME_MS
                        if (silenceMs >= END_SILENCE_MS || elapsedMs > MAX_UTTERANCE_MS) break
                    }
                }
            } finally {
                runCatching { record.stop() }
                record.release()
                _amplitude.value = 0f
            }

            if (!speechStarted || pcm.size() < SAMPLE_RATE / 4) {   // < ~125 ms of audio
                _sttState.value = SttState.IDLE
                _lastError.value = "I didn't hear anything."
                return@launch
            }

            _sttState.value = SttState.PROCESSING
            try {
                val hint = settingsRepository.voiceLanguage.first()
                val t = sarvam.transcribeDetailed(pcm.toByteArray(), SAMPLE_RATE, hint)
                lastLanguage = t.languageCode ?: lastLanguage
                _partialTranscript.value = t.text
                _sttState.value = SttState.IDLE
                if (t.text.isNotBlank()) withContext(Dispatchers.Main) { onResult(t.text) }
                else _lastError.value = "I couldn't make that out. Please try again."
            } catch (e: Exception) {
                // Honest fallback: tell the user, and use on-device recognition next time.
                cloudDisabledForSession = true
                _engineInUse.value = Engine.ON_DEVICE
                fail("Cloud speech failed (${e.message?.take(60)}). Switching to on-device recognition — please say that again.")
            }
        }
    }

    // ── On-device recognizer (Android SpeechRecognizer) ───────────────────────

    private suspend fun startSystemRecognizer(onResult: (String) -> Unit) {
        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            fail("No speech recognizer is available on this device. You can type instead.")
            return
        }
        val langPref = settingsRepository.voiceLanguage.first()
        recognizer?.destroy()
        recognizer = SpeechRecognizer.createSpeechRecognizer(context).also { sr ->
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(p: Bundle?) { _sttState.value = SttState.LISTENING }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(dB: Float) {
                    // RMS dB is roughly -2..10 on most devices → map to 0..1 (real level).
                    _amplitude.value = ((dB + 2f) / 12f).coerceIn(0f, 1f)
                }
                override fun onBufferReceived(b: ByteArray?) {}
                override fun onEndOfSpeech() { _sttState.value = SttState.PROCESSING; _amplitude.value = 0f }
                override fun onPartialResults(p: Bundle?) {
                    p?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                        ?.let { _partialTranscript.value = it }
                }
                override fun onEvent(t: Int, p: Bundle?) {}
                override fun onError(error: Int) {
                    _amplitude.value = 0f
                    fail(when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "I didn't catch that."
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission is needed to listen."
                        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                            "The on-device recognizer needs a network or an offline language pack."
                        else -> "Speech recognition error ($error)."
                    })
                }
                override fun onResults(results: Bundle?) {
                    val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                    _sttState.value = SttState.IDLE
                    _amplitude.value = 0f
                    if (langPref != "auto") lastLanguage = langPref
                    if (text.isNotBlank()) { _partialTranscript.value = text; onResult(text) }
                }
            })
            sr.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE,
                    if (langPref == "auto") Locale.getDefault().toLanguageTag() else langPref)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 700L)
            })
        }
    }

    private fun fail(message: String) {
        _sttState.value = SttState.ERROR
        _lastError.value = message
    }

    // ═══ Speaking ═════════════════════════════════════════════════════════════

    /** Speak a reply if replies are enabled. */
    fun speak(text: String) {
        if (_ttsEnabled.value) speakAlways(text)
    }

    /** Speak regardless of the reply toggle (floating companion, accessibility narration). */
    fun speakAlways(text: String) {
        val clean = text
            .replace(Regex("\\*+"), "")
            .replace(Regex("`+"), "")
            .replace(Regex("#+\\s*"), "")
            .replace(Regex("\\[(.*?)]\\(.*?\\)"), "$1")
            .trim()
            .take(900)
        if (clean.isBlank()) return
        stopSpeaking()
        speakJob = scope.launch {
            val lang = lastLanguage ?: settingsRepository.voiceLanguage.first().takeIf { it != "auto" } ?: "en-IN"
            val useCloud = settingsRepository.voiceProvider.first() != "system" &&
                !cloudDisabledForSession && sarvam.hasKey() && isOnline()
            if (useCloud) {
                try {
                    val wav = sarvam.synthesize(clean, lang, null)
                    playWav(wav)
                    return@launch
                } catch (e: Exception) {
                    _lastError.value = "Cloud voice unavailable — using the device voice."
                }
            }
            speakWithSystemTts(clean, lang)
        }
    }

    private suspend fun playWav(wav: ByteArray) = withContext(Dispatchers.IO) {
        val info = SarvamSpeechClient.parseWav(wav) ?: throw IllegalStateException("Unreadable audio")
        val channelMask = if (info.channels == 2) AudioFormat.CHANNEL_OUT_STEREO else AudioFormat.CHANNEL_OUT_MONO
        val minBuf = AudioTrack.getMinBufferSize(info.sampleRate, channelMask, AudioFormat.ENCODING_PCM_16BIT)
        val track = AudioTrack.Builder()
            .setAudioAttributes(assistantAttributes())
            .setAudioFormat(AudioFormat.Builder()
                .setSampleRate(info.sampleRate).setChannelMask(channelMask)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
            .setBufferSizeInBytes(maxOf(minBuf, 8192))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        audioTrack = track
        requestFocus()
        _isSpeaking.value = true
        try {
            track.play()
            var off = info.dataOffset
            val end = info.dataOffset + info.dataSize
            while (off < end && isActive && audioTrack === track) {
                val len = minOf(4096, end - off)
                val w = track.write(wav, off, len)
                if (w <= 0) break
                off += w
            }
            if (audioTrack === track) track.stop()
        } finally {
            track.release()
            if (audioTrack === track) audioTrack = null
            _isSpeaking.value = false
            abandonFocus()
        }
    }

    private fun speakWithSystemTts(text: String, lang: String) {
        val engine = tts ?: return
        if (!ttsReady) return
        val locale = Locale.forLanguageTag(lang)
        if (engine.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) engine.language = locale
        scope.launch { engine.setSpeechRate(settingsRepository.speechRate.first()) }
        requestFocus()
        _isSpeaking.value = true
        engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "assissbot_${System.currentTimeMillis()}")
    }

    /** Interrupt any speech immediately. */
    fun stopSpeaking() {
        speakJob?.cancel()
        audioTrack?.let { t -> audioTrack = null; runCatching { t.pause(); t.flush() } }
        tts?.stop()
        _isSpeaking.value = false
        abandonFocus()
    }

    // ── System TTS init ───────────────────────────────────────────────────────

    private fun initTts() {
        tts = TextToSpeech(context, { status ->
            if (status == TextToSpeech.SUCCESS) configureTts()
            else tts = TextToSpeech(context) { s -> if (s == TextToSpeech.SUCCESS) configureTts() }
        }, "com.google.android.tts")
    }

    private fun configureTts() {
        ttsReady = true
        val engine = tts ?: return
        engine.setAudioAttributes(assistantAttributes())
        engine.setOnUtteranceProgressListener(object : android.speech.tts.UtteranceProgressListener() {
            override fun onStart(id: String?) { _isSpeaking.value = true }
            override fun onDone(id: String?) { _isSpeaking.value = false; abandonFocus() }
            @Deprecated("Deprecated in Java")
            override fun onError(id: String?) { _isSpeaking.value = false; abandonFocus() }
        })
        val locale = Locale.getDefault()
        engine.language = locale
        val best: Voice? = engine.voices
            ?.filter { v ->
                !v.isNetworkConnectionRequired && v.locale.language == locale.language &&
                    (v.features == null || !v.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))
            }
            ?.maxByOrNull { it.quality }
        if (best != null) engine.voice = best
    }

    // ── Audio focus ───────────────────────────────────────────────────────────

    private fun assistantAttributes() = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANT)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    private fun requestFocus() {
        val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(assistantAttributes())
            .build()
        focusRequest = req
        audioManager.requestAudioFocus(req)
    }

    private fun abandonFocus() {
        focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
        focusRequest = null
    }

    // ── PCM helpers ───────────────────────────────────────────────────────────

    private fun rms(buf: ShortArray, n: Int): Double {
        var sum = 0.0
        for (i in 0 until n) { val s = buf[i] / 32768.0; sum += s * s }
        return sqrt(sum / n)
    }

    private fun toBytes(buf: ShortArray, n: Int): ByteArray {
        val out = ByteArray(n * 2)
        for (i in 0 until n) {
            val v = buf[i].toInt()
            out[2 * i] = (v and 0xFF).toByte()
            out[2 * i + 1] = ((v shr 8) and 0xFF).toByte()
        }
        return out
    }

    private companion object {
        const val SAMPLE_RATE = 16_000
        const val FRAME_MS = 20
        const val FRAME_SAMPLES = SAMPLE_RATE * FRAME_MS / 1000      // 320
        const val CALIBRATION_FRAMES = 12                              // ~240 ms noise floor
        const val START_FRAMES = 3                                     // 60 ms of voice to start
        const val PRE_ROLL_FRAMES = 15                                 // keep 300 ms before onset
        const val END_SILENCE_MS = 900
        const val NO_SPEECH_TIMEOUT_MS = 7_000
        const val MAX_UTTERANCE_MS = 20_000
        const val MIN_THRESHOLD = 0.012
    }
}
