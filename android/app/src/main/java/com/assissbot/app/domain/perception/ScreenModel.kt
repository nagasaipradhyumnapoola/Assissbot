package com.assissbot.app.domain.perception

/**
 * Assissbot Perception Engine — structured, versioned semantic screen model.
 *
 * Pure Kotlin (no Android types) so the Delta engine is deterministic and JVM-testable.
 * The AccessibilityService converts the live node tree into these objects.
 */

enum class ElementRole { BUTTON, INPUT, TEXT, IMAGE, CHECKBOX, SWITCH, LIST, DIALOG, PROGRESS, CONTAINER }

data class Bounds(val left: Int, val top: Int, val right: Int, val bottom: Int) {
    val centerX: Int get() = (left + right) / 2
    val centerY: Int get() = (top + bottom) / 2
    val isEmpty: Boolean get() = right <= left || bottom <= top
    fun contains(x: Int, y: Int): Boolean = x in left until right && y in top until bottom
}

data class ScreenElement(
    /** Stable identity used to match the same element across observations. */
    val key: String,
    val role: ElementRole,
    /** Visible text or content description. */
    val label: String,
    /** Hint / state text for inputs (e.g. typed value), if any. */
    val value: String = "",
    val resourceId: String = "",
    val bounds: Bounds = Bounds(0, 0, 0, 0),
    val clickable: Boolean = false,
    val editable: Boolean = false,
    val scrollable: Boolean = false,
    val enabled: Boolean = true,
    val checked: Boolean = false,
    val selected: Boolean = false,
    val focused: Boolean = false
) {
    val isActionable: Boolean get() = clickable || editable || scrollable

    /** Short spoken/LLM-friendly description. */
    fun describe(): String = buildString {
        append(role.name.lowercase())
        if (label.isNotBlank()) append(" \"").append(label.take(80)).append('"')
        if (value.isNotBlank() && value != label) append(" value=\"").append(value.take(60)).append('"')
        if (!enabled) append(" (disabled)")
        if (checked) append(" (on)")
        if (selected) append(" (selected)")
        if (focused) append(" (focused)")
    }
}

data class ScreenObservation(
    /** Monotonic version — any action must target the current version (stale-screen guard). */
    val version: Long,
    val packageName: String,
    val windowTitle: String,
    val timestampMs: Long,
    val elements: List<ScreenElement>
) {
    /** Structural fingerprint — identical screens produce identical fingerprints (duplicate suppression). */
    val fingerprint: Int by lazy {
        var h = packageName.hashCode() * 31 + windowTitle.hashCode()
        for (e in elements) {
            h = h * 31 + e.key.hashCode()
            h = h * 31 + e.label.hashCode()
            h = h * 31 + e.value.hashCode()
            h = h * 31 + (if (e.enabled) 1 else 0) + (if (e.checked) 2 else 0) + (if (e.selected) 4 else 0)
        }
        h
    }

    val actionable: List<ScreenElement> get() = elements.filter { it.isActionable && it.enabled }

    /** Concise structured observation for the reasoning model (never a raw dump). */
    fun toPrompt(maxElements: Int = 60): String = buildString {
        appendLine("App: $packageName${if (windowTitle.isNotBlank()) " — $windowTitle" else ""} (screen v$version)")
        val shown = elements.filter { it.label.isNotBlank() || it.isActionable }.take(maxElements)
        shown.forEachIndexed { i, e -> appendLine("${i + 1}. ${e.describe()}") }
        val hidden = elements.size - shown.size
        if (hidden > 0) appendLine("(+$hidden more elements not shown — ask to read everything)")
    }
}
