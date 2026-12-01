package com.assissbot.app.domain.perception

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicLong

/**
 * In-process hub holding the latest versioned [ScreenObservation] and the recent
 * [ScreenDelta] history. The AccessibilityService feeds it (debounced); the agent loop,
 * ScreenTool, accessibility narration and UI all read from it — one shared truth.
 */
object PerceptionHub {

    private const val MAX_HISTORY = 40

    private val versions = AtomicLong(0)
    private val lock = Any()
    private val history = ArrayDeque<ScreenDelta>()

    private val _latest = MutableStateFlow<ScreenObservation?>(null)
    val latest: StateFlow<ScreenObservation?> = _latest.asStateFlow()

    private val _deltas = MutableSharedFlow<ScreenDelta>(extraBufferCapacity = 32)
    /** Emits only non-empty deltas (unchanged screens are suppressed). */
    val deltas: SharedFlow<ScreenDelta> = _deltas.asSharedFlow()

    /** Version for the observation about to be built. */
    fun nextVersion(): Long = versions.incrementAndGet()

    /** Installed by the AccessibilityService: synchronously captures the live screen. */
    @Volatile var refresher: (() -> ScreenObservation?)? = null

    /** Capture a fresh observation now (if perception is active) and return the latest. */
    fun refresh(): ScreenObservation? {
        refresher?.invoke()?.let { ingest(it) }
        return _latest.value
    }

    /** First screen version belonging to the current agent task. */
    @Volatile var sessionStartVersion: Long = 0
        private set

    /** Agent-visible history ("changes"/"skipped") never reaches back before this point. */
    fun markSessionStart() { sessionStartVersion = currentVersion }

    data class TargetResolution(val element: ScreenElement?, val ambiguous: Boolean)

    /**
     * THE single target resolver used by both the authorization policy and the executor,
     * so the element that was authorized is exactly the element that gets activated.
     * Exact (case-insensitive) label match wins; otherwise substring match on label/id.
     * More than one distinct candidate ⇒ ambiguous.
     */
    fun resolveTarget(query: String, editableOnly: Boolean = false): TargetResolution {
        val q = query.lowercase().trim()
        val els = _latest.value?.elements.orEmpty()
            .filter { !editableOnly || it.editable }
            .filter { !it.bounds.isEmpty }
        if (q.isEmpty()) {
            if (!editableOnly) return TargetResolution(null, false)
            val focused = els.filter { it.focused }
            val pick = focused.ifEmpty { els }
            return TargetResolution(pick.firstOrNull(), pick.size > 1 && focused.size != 1)
        }
        val exact = els.filter { it.label.lowercase() == q }
        if (exact.isNotEmpty()) return TargetResolution(exact.first(), exact.distinctBy { it.bounds }.size > 1)
        val partial = els.filter { it.label.lowercase().contains(q) || it.resourceId.lowercase().contains(q) }
        if (partial.isEmpty()) return TargetResolution(null, false)
        val preferred = partial.filter { it.clickable || it.editable }.ifEmpty { partial }
        return TargetResolution(preferred.first(), preferred.distinctBy { it.bounds }.size > 1)
    }

    val currentVersion: Long get() = _latest.value?.version ?: 0

    /**
     * Accept a fresh observation. Returns the delta if anything meaningful changed,
     * or null for a duplicate/unchanged screen (which is then not re-announced).
     */
    fun ingest(observation: ScreenObservation): ScreenDelta? {
        val delta: ScreenDelta
        synchronized(lock) {
            val prev = _latest.value
            delta = DeltaEngine.diff(prev, observation)
            if (prev != null && delta.isEmpty) return null
            _latest.value = observation
            history.addLast(delta)
            while (history.size > MAX_HISTORY) history.removeFirst()
        }
        _deltas.tryEmit(delta)
        return delta
    }

    fun recentDeltas(count: Int = 5): List<ScreenDelta> = synchronized(lock) { history.toList().takeLast(count) }

    /** All deltas newer than [version] — "what changed since I last looked?". */
    fun deltasSince(version: Long): List<ScreenDelta> = synchronized(lock) {
        history.filter { it.toVersion > version }
    }

    /** Low-importance changes not included in summaries — "what did you skip?". */
    fun skippedSince(version: Long): List<Change> = deltasSince(version).flatMap { it.minor }

    /** Wait (bounded) for the screen to settle into a version newer than [version]. */
    suspend fun awaitNewerThan(version: Long, timeoutMs: Long): ScreenObservation? =
        withTimeoutOrNull(timeoutMs) {
            _latest.filterNotNull().first { it.version > version }
        }

    /** Smallest element whose bounds contain (x, y) on the current screen. */
    fun elementAt(x: Int, y: Int): ScreenElement? =
        _latest.value?.elements
            ?.filter { !it.bounds.isEmpty && it.bounds.contains(x, y) }
            ?.minByOrNull { (it.bounds.right - it.bounds.left).toLong() * (it.bounds.bottom - it.bounds.top) }

    fun findByLabel(query: String): ScreenElement? = resolveTarget(query).element

    fun reset() = synchronized(lock) {
        history.clear()
        _latest.value = null
        sessionStartVersion = 0
    }
}
