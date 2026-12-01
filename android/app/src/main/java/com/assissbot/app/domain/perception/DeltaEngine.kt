package com.assissbot.app.domain.perception

import kotlin.math.abs

/**
 * Assissbot Delta Engine — event-driven semantic change detection.
 *
 * Compares two [ScreenObservation]s locally (plain CPU, no network, no AI) and produces
 * meaningful, prioritized changes: price/fee changes, new dialogs, errors, app/window
 * transitions, loading completion, state toggles, added/removed content.
 *
 * Unchanged screens yield an empty delta, so the assistant never re-narrates them.
 */

enum class ChangeKind {
    WINDOW_CHANGED, DIALOG_APPEARED, ERROR_APPEARED, PRICE_CHANGED, VALUE_CHANGED,
    LOADING_FINISHED, STATE_CHANGED, ELEMENT_ADDED, ELEMENT_REMOVED
}

enum class Importance { HIGH, MEDIUM, LOW }

data class Change(
    val kind: ChangeKind,
    val importance: Importance,
    val description: String,
    val elementKey: String? = null
)

data class ScreenDelta(
    val fromVersion: Long,
    val toVersion: Long,
    val packageName: String,
    val changes: List<Change>
) {
    val isEmpty: Boolean get() = changes.isEmpty()
    val significant: List<Change> get() = changes.filter { it.importance != Importance.LOW }
    val minor: List<Change> get() = changes.filter { it.importance == Importance.LOW }

    /** Spoken/LLM summary: most important first, minor changes counted, never silently dropped. */
    fun narrate(maxItems: Int = 3): String {
        if (isEmpty) return "No changes."
        val ordered = changes.sortedBy { it.importance.ordinal }
        val head = ordered.take(maxItems).joinToString(" ") { it.description.trimEnd('.') + "." }
        val rest = ordered.size - maxItems
        return if (rest > 0) "$head ($rest more minor change${if (rest == 1) "" else "s"} — ask \"what did you skip\".)" else head
    }
}

/** A parsed monetary amount found in text. */
data class Money(val symbol: String, val amount: Double) {
    fun format(): String =
        if (amount % 1.0 == 0.0) "$symbol${amount.toLong()}" else "$symbol${"%.2f".format(amount)}"
}

object DeltaEngine {

    private val MONEY = Regex("""(₹|Rs\.?|INR|\$|€|£)\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)""", RegexOption.IGNORE_CASE)

    private val ERROR_WORDS = Regex(
        """\b(error|failed|failure|invalid|incorrect|declined|insufficient|expired|unavailable|""" +
            """not available|try again|unable|wrong|blocked|denied|timed out|sold out)\b""",
        RegexOption.IGNORE_CASE
    )

    private val DIALOG_WORDS = Regex(
        """\b(are you sure|confirm|allow|permission|cancel|proceed|continue\?|update available|sign in|log in|verify)\b""",
        RegexOption.IGNORE_CASE
    )

    fun parseMoney(text: String): Money? {
        val m = MONEY.find(text) ?: return null
        val sym = when (m.groupValues[1].lowercase().trimEnd('.')) {
            "rs", "inr" -> "₹"
            else -> m.groupValues[1]
        }
        val amt = m.groupValues[2].replace(",", "").toDoubleOrNull() ?: return null
        return Money(sym, amt)
    }

    fun diff(prev: ScreenObservation?, curr: ScreenObservation): ScreenDelta {
        if (prev == null) {
            return ScreenDelta(0, curr.version, curr.packageName, listOf(
                Change(ChangeKind.WINDOW_CHANGED, Importance.MEDIUM, "Now on ${appLabel(curr)}.")
            ))
        }
        if (prev.fingerprint == curr.fingerprint && prev.packageName == curr.packageName) {
            return ScreenDelta(prev.version, curr.version, curr.packageName, emptyList())
        }

        val changes = mutableListOf<Change>()

        // ── App / window transition ────────────────────────────────────────────
        if (prev.packageName != curr.packageName || (curr.windowTitle.isNotBlank() && prev.windowTitle != curr.windowTitle)) {
            changes += Change(ChangeKind.WINDOW_CHANGED, Importance.HIGH, "Now on ${appLabel(curr)}.")
            // A full app switch: summarize, don't enumerate hundreds of add/removes.
            if (prev.packageName != curr.packageName) {
                addArrivalHighlights(curr, changes)
                return ScreenDelta(prev.version, curr.version, curr.packageName, dedupe(changes))
            }
        }

        val before = prev.elements.associateBy { it.key }
        val after = curr.elements.associateBy { it.key }

        // ── Changed elements (same identity, different content/state) ──────────
        for ((key, now) in after) {
            val was = before[key] ?: continue
            compareElement(was, now)?.let { changes += it }
        }

        // ── Added elements ─────────────────────────────────────────────────────
        val beforeLabels = prev.elements.map { it.label }.toHashSet()
        val added = after.keys.filter { it !in before }.mapNotNull { after[it] }
            // Moved elements (same label, new key) are not real additions.
            .filter { it.label.isBlank() || it.label !in beforeLabels }
        for (e in added) changes += classifyAdded(e)

        // ── Removed elements ───────────────────────────────────────────────────
        val afterLabels = curr.elements.map { it.label }.toHashSet()
        val removed = before.keys.filter { it !in after }.mapNotNull { before[it] }
            .filter { it.label.isBlank() || it.label !in afterLabels }
        for (e in removed) {
            changes += if (e.role == ElementRole.PROGRESS)
                Change(ChangeKind.LOADING_FINISHED, Importance.MEDIUM, "Loading finished.", e.key)
            else if (e.label.isNotBlank())
                Change(ChangeKind.ELEMENT_REMOVED, Importance.LOW, "\"${e.label.take(60)}\" disappeared.", e.key)
            else continue
        }

        return ScreenDelta(prev.version, curr.version, curr.packageName, dedupe(changes))
    }

    private fun compareElement(was: ScreenElement, now: ScreenElement): Change? {
        // Price / amount change — the signature Delta case.
        val oldMoney = parseMoney(was.label) ?: parseMoney(was.value)
        val newMoney = parseMoney(now.label) ?: parseMoney(now.value)
        if (oldMoney != null && newMoney != null && abs(oldMoney.amount - newMoney.amount) > 0.001) {
            val diff = newMoney.amount - oldMoney.amount
            val dir = if (diff > 0) "increased" else "decreased"
            val delta = Money(newMoney.symbol, abs(diff)).format()
            val subject = contextLabel(now.label)
            return Change(
                ChangeKind.PRICE_CHANGED,
                if (diff > 0) Importance.HIGH else Importance.MEDIUM,
                "${subject}$dir from ${oldMoney.format()} to ${newMoney.format()} (${if (diff > 0) "+" else "−"}$delta).",
                now.key
            )
        }

        if (was.label != now.label || was.value != now.value) {
            val text = (now.label + " " + now.value).trim()
            if (ERROR_WORDS.containsMatchIn(text)) {
                return Change(ChangeKind.ERROR_APPEARED, Importance.HIGH, "Error shown: \"${text.take(100)}\".", now.key)
            }
            if (now.label.isBlank() && now.value.isBlank()) return null
            return Change(
                ChangeKind.VALUE_CHANGED, Importance.MEDIUM,
                "\"${was.label.ifBlank { was.value }.take(50)}\" changed to \"${now.label.ifBlank { now.value }.take(50)}\".",
                now.key
            )
        }

        if (was.enabled != now.enabled) {
            val what = now.label.ifBlank { now.role.name.lowercase() }.take(50)
            return Change(
                ChangeKind.STATE_CHANGED,
                if (now.enabled && now.clickable) Importance.MEDIUM else Importance.LOW,
                "\"$what\" is now ${if (now.enabled) "enabled" else "disabled"}.", now.key
            )
        }
        if (was.checked != now.checked || was.selected != now.selected) {
            val what = now.label.ifBlank { now.role.name.lowercase() }.take(50)
            val state = when {
                was.checked != now.checked -> if (now.checked) "on" else "off"
                else -> if (now.selected) "selected" else "deselected"
            }
            return Change(ChangeKind.STATE_CHANGED, Importance.LOW, "\"$what\" is now $state.", now.key)
        }
        return null
    }

    private fun classifyAdded(e: ScreenElement): Change {
        val text = (e.label + " " + e.value).trim()
        return when {
            e.role == ElementRole.DIALOG ->
                Change(ChangeKind.DIALOG_APPEARED, Importance.HIGH, "A dialog appeared${if (text.isNotBlank()) ": \"${text.take(100)}\"" else ""}.", e.key)
            ERROR_WORDS.containsMatchIn(text) ->
                Change(ChangeKind.ERROR_APPEARED, Importance.HIGH, "Error shown: \"${text.take(100)}\".", e.key)
            DIALOG_WORDS.containsMatchIn(text) && e.clickable ->
                Change(ChangeKind.DIALOG_APPEARED, Importance.HIGH, "New prompt: \"${text.take(80)}\".", e.key)
            parseMoney(text) != null ->
                Change(ChangeKind.PRICE_CHANGED, Importance.MEDIUM, "New amount shown: \"${text.take(80)}\".", e.key)
            e.role == ElementRole.PROGRESS ->
                Change(ChangeKind.ELEMENT_ADDED, Importance.LOW, "Loading…", e.key)
            else ->
                Change(ChangeKind.ELEMENT_ADDED, Importance.LOW, "New: ${e.describe()}.", e.key)
        }
    }

    private fun addArrivalHighlights(curr: ScreenObservation, out: MutableList<Change>) {
        curr.elements.forEach { e ->
            val text = (e.label + " " + e.value).trim()
            if (e.role == ElementRole.DIALOG || ERROR_WORDS.containsMatchIn(text)) out += classifyAdded(e)
        }
    }

    /** Use a short leading phrase as the subject, e.g. "Total ₹239" → "Total ". */
    private fun contextLabel(label: String): String {
        val before = MONEY.find(label)?.let { label.substring(0, it.range.first) }?.trim()?.trimEnd(':', '-')
        return if (!before.isNullOrBlank() && before.length <= 30) "$before " else "Amount "
    }

    private fun appLabel(o: ScreenObservation): String =
        o.windowTitle.ifBlank { o.packageName.substringAfterLast('.').replaceFirstChar { it.uppercase() } }

    private fun dedupe(list: List<Change>): List<Change> =
        list.distinctBy { it.kind to it.description }
}
