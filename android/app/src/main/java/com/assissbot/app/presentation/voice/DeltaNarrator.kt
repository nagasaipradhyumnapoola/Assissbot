package com.assissbot.app.presentation.voice

import android.content.Context
import android.os.VibrationEffect
import android.os.VibratorManager
import com.assissbot.app.data.repository.SettingsRepository
import com.assissbot.app.domain.perception.Change
import com.assissbot.app.domain.perception.Importance
import com.assissbot.app.domain.perception.PerceptionHub
import com.assissbot.app.domain.perception.ScreenDelta
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Accessibility Mode — spoken Delta announcements.
 *
 * Listens to the Delta engine and, only in Accessibility Mode, speaks what changed:
 *  essential → high-importance only (price increases, errors, dialogs, app switches)
 *  balanced  → high + medium
 *  detailed  → everything, top 5 per announcement
 *  complete  → everything
 * Bursts are coalesced (one announcement per settle), the user is never talked over while
 * speaking, and high-importance changes get a distinct haptic. Nothing omitted is lost —
 * "what did you skip?" reads the minor changes back.
 */
@Singleton
class DeltaNarrator @Inject constructor(
    @ApplicationContext private val context: Context,
    private val settings: SettingsRepository,
    private val voice: VoiceInputManager
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val pending = mutableListOf<Change>()
    private var flushJob: Job? = null
    private var started = false

    fun start() {
        if (started) return
        started = true
        scope.launch {
            PerceptionHub.deltas.collect { delta -> onDelta(delta) }
        }
    }

    private suspend fun onDelta(delta: ScreenDelta) {
        if (settings.appMode.first() != "accessibility") return
        val level = settings.narrationLevel.first()
        val kept = delta.changes.filter { c ->
            when (level) {
                "essential" -> c.importance == Importance.HIGH
                "detailed", "complete" -> true
                else -> c.importance != Importance.LOW
            }
        }
        if (kept.isEmpty()) return
        synchronized(pending) { pending += kept }
        flushJob?.cancel()
        flushJob = scope.launch {
            delay(COALESCE_MS)
            flush(level)
        }
    }

    private suspend fun flush(level: String) {
        // Never talk over the user or interrupt an answer in progress.
        var waited = 0L
        while ((voice.sttState.value == VoiceInputManager.SttState.LISTENING || voice.isSpeaking.value) && waited < 8_000) {
            delay(250); waited += 250
        }
        val batch = synchronized(pending) { pending.toList().also { pending.clear() } }
        if (batch.isEmpty()) return
        val merged = ScreenDelta(0, 0, "", batch)
        val max = when (level) { "essential" -> 2; "balanced" -> 3; "detailed" -> 5; else -> 12 }
        if (batch.any { it.importance == Importance.HIGH } && settings.haptics.first()) buzz()
        voice.speakAlways(merged.narrate(maxItems = max))
    }

    private fun buzz() {
        runCatching {
            val vibrator = if (android.os.Build.VERSION.SDK_INT >= 31)
                (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            else @Suppress("DEPRECATION") (context.getSystemService(Context.VIBRATOR_SERVICE) as android.os.Vibrator)
            vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 40, 60, 40), -1))
        }
    }

    private companion object {
        const val COALESCE_MS = 700L
    }
}
