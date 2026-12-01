package com.assissbot.app.data.remote

import android.util.Base64
import com.google.gson.Gson
import com.google.gson.JsonObject
import com.assissbot.app.data.remote.capability.Capability
import com.assissbot.app.data.remote.capability.SpeechRecognitionProvider
import com.assissbot.app.data.remote.capability.SpeechSynthesisProvider
import com.assissbot.app.data.repository.SettingsRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Sarvam AI speech — Saaras (speech-to-text) and Bulbul (text-to-speech).
 *
 * Verified contracts (live round-trip, Dec 2026):
 *  - STT  POST https://api.sarvam.ai/speech-to-text  multipart {file, model=saaras:v3,
 *         language_code=unknown|xx-IN} → {transcript, language_code, language_probability}
 *  - TTS  POST https://api.sarvam.ai/text-to-speech  json {text, target_language_code,
 *         model=bulbul:v3} → {audios:[base64 WAV]}
 *  Auth: `api-subscription-key` header.
 */
@Singleton
class SarvamSpeechClient @Inject constructor(
    private val client: OkHttpClient,
    private val gson: Gson,
    private val settingsRepository: SettingsRepository
) : SpeechRecognitionProvider, SpeechSynthesisProvider {

    override val id = "sarvam-speech"
    override val displayName = "Sarvam AI (Saaras + Bulbul)"
    override val capabilities = setOf(Capability.SPEECH_RECOGNITION, Capability.SPEECH_SYNTHESIS)

    data class Transcript(val text: String, val languageCode: String?, val confidence: Double?)

    suspend fun hasKey(): Boolean = settingsRepository.sarvamApiKey.first().isNotBlank()

    /** Languages Bulbul can speak; anything else falls back to Indian English. */
    val ttsLanguages = setOf(
        "bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"
    )

    override suspend fun transcribe(pcm: ByteArray, sampleRate: Int, languageHint: String?): String =
        transcribeDetailed(pcm, sampleRate, languageHint).text

    suspend fun transcribeDetailed(pcm: ByteArray, sampleRate: Int, languageHint: String?): Transcript =
        withContext(Dispatchers.IO) {
            val key = settingsRepository.sarvamApiKey.first().trim()
            require(key.isNotBlank()) { "Sarvam key not set." }
            val wav = pcm16ToWav(pcm, sampleRate)
            val body = MultipartBody.Builder().setType(MultipartBody.FORM)
                .addFormDataPart("file", "speech.wav", wav.toRequestBody("audio/wav".toMediaType()))
                .addFormDataPart("model", "saaras:v3")
                .addFormDataPart("language_code", languageHint?.takeIf { it.isNotBlank() && it != "auto" } ?: "unknown")
                .build()
            val req = Request.Builder()
                .url("https://api.sarvam.ai/speech-to-text")
                .header("api-subscription-key", key)
                .post(body)
                .build()
            client.newCall(req).execute().use { resp ->
                val text = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) throw IOException("Sarvam STT HTTP ${resp.code}: ${text.take(200)}")
                val json = gson.fromJson(text, JsonObject::class.java)
                Transcript(
                    text = json.get("transcript")?.asString.orEmpty().trim(),
                    languageCode = json.get("language_code")?.takeIf { !it.isJsonNull }?.asString,
                    confidence = json.get("language_probability")?.takeIf { !it.isJsonNull }?.asDouble
                )
            }
        }

    /** Returns a complete WAV file (RIFF) as produced by Bulbul. */
    override suspend fun synthesize(text: String, language: String, voice: String?): ByteArray =
        withContext(Dispatchers.IO) {
            val key = settingsRepository.sarvamApiKey.first().trim()
            require(key.isNotBlank()) { "Sarvam key not set." }
            val lang = if (language in ttsLanguages) language else "en-IN"
            val payload = JsonObject().apply {
                addProperty("text", text.take(1500))
                addProperty("target_language_code", lang)
                addProperty("model", "bulbul:v3")
                if (!voice.isNullOrBlank()) addProperty("speaker", voice)
            }
            val req = Request.Builder()
                .url("https://api.sarvam.ai/text-to-speech")
                .header("api-subscription-key", key)
                .post(gson.toJson(payload).toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(req).execute().use { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) throw IOException("Sarvam TTS HTTP ${resp.code}: ${body.take(200)}")
                val audios = gson.fromJson(body, JsonObject::class.java).getAsJsonArray("audios")
                    ?: throw IOException("Sarvam TTS returned no audio.")
                // Long text may come back in several chunks — concatenate their PCM.
                val chunks = audios.map { Base64.decode(it.asString, Base64.DEFAULT) }
                if (chunks.size == 1) chunks[0] else concatWavs(chunks)
            }
        }

    companion object {
        /** Wrap raw little-endian PCM16 mono samples in a WAV container. */
        fun pcm16ToWav(pcm: ByteArray, sampleRate: Int, channels: Int = 1): ByteArray {
            val byteRate = sampleRate * channels * 2
            val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
                put("RIFF".toByteArray()); putInt(36 + pcm.size); put("WAVE".toByteArray())
                put("fmt ".toByteArray()); putInt(16); putShort(1); putShort(channels.toShort())
                putInt(sampleRate); putInt(byteRate); putShort((channels * 2).toShort()); putShort(16)
                put("data".toByteArray()); putInt(pcm.size)
            }.array()
            return header + pcm
        }

        data class WavInfo(val sampleRate: Int, val channels: Int, val bitsPerSample: Int, val dataOffset: Int, val dataSize: Int)

        /** Minimal RIFF parser: finds the fmt and data chunks. */
        fun parseWav(wav: ByteArray): WavInfo? {
            if (wav.size < 44 || String(wav, 0, 4) != "RIFF" || String(wav, 8, 4) != "WAVE") return null
            val buf = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN)
            var pos = 12
            var rate = 0; var ch = 1; var bits = 16
            while (pos + 8 <= wav.size) {
                val id = String(wav, pos, 4)
                val size = buf.getInt(pos + 4)
                if (id == "fmt ") {
                    ch = buf.getShort(pos + 10).toInt()
                    rate = buf.getInt(pos + 12)
                    bits = buf.getShort(pos + 22).toInt()
                } else if (id == "data") {
                    val dataSize = minOf(size, wav.size - (pos + 8)).coerceAtLeast(0)
                    return WavInfo(rate, ch, bits, pos + 8, dataSize)
                }
                pos += 8 + size + (size and 1)
            }
            return null
        }

        private fun concatWavs(chunks: List<ByteArray>): ByteArray {
            val first = parseWav(chunks[0]) ?: return chunks[0]
            val pcm = ByteArrayOutputStream()
            chunks.forEach { c -> parseWav(c)?.let { pcm.write(c, it.dataOffset, it.dataSize) } }
            return pcm16ToWav(pcm.toByteArray(), first.sampleRate, first.channels)
        }
    }
}
