package com.assissbot.app.domain.tools

import com.assissbot.app.domain.execution.SensitiveApps
import com.assissbot.app.domain.perception.PerceptionHub
import com.assissbot.app.domain.perception.ScreenElement
import com.assissbot.app.service.AssissbotAccessibilityService
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.coroutines.resume

/**
 * Gives the AI agent full control over the Android screen via AccessibilityService.
 *
 * Exposed sub-tools:
 *   action=read   → dump all visible text + interactive elements
 *   action=click  → click element matching query text
 *   action=input  → type text into a field
 *   action=scroll → scroll up/down/left/right
 *   action=swipe  → swipe gesture (for apps without a11y nodes)
 *   action=tap    → tap at exact x,y coordinates
 *   action=back   → press Back
 *   action=home   → press Home
 */
@Singleton
class ScreenTool @Inject constructor() : Tool {

    override val name = "control_screen"
    override val description = """
        Read the current Android screen content or interact with UI elements.
        The AI agent can read text, click buttons, type into fields, and scroll — just like a human.
        Requires the Assissbot Accessibility Service to be enabled in system Settings → Accessibility.
    """.trimIndent()

    override val parameters = mapOf(
        "action" to ToolParameter(
            "string",
            "What to do: 'read' (structured view of the screen), 'changes' (what changed since you last looked), " +
                "'skipped' (minor changes left out of summaries), 'actions' (what can be tapped/typed), " +
                "'click', 'input', 'scroll', 'swipe', 'tap', 'back', 'home', 'recents'"
        ),
        "query" to ToolParameter("string", "For 'click': text/label/id of element to click. For 'input': field hint or leave empty for focused field."),
        "text" to ToolParameter("string", "For 'input': the text to type."),
        "direction" to ToolParameter("string", "For 'scroll'/'swipe': 'up', 'down', 'left', 'right'."),
        "x" to ToolParameter("number", "For 'tap': x coordinate in screen pixels (must hit a visible element)."),
        "y" to ToolParameter("number", "For 'tap': y coordinate in screen pixels (must hit a visible element)."),
        "screen_version" to ToolParameter(
            "number",
            "Optional: the screen version (vN) your action was planned against. If the screen changed since, the action is rejected as stale."
        )
    )
    override val requiredParameters = listOf("action")

    /** Version up to which changes were already reported to the agent. */
    @Volatile private var lastReportedVersion: Long = 0

    override suspend fun execute(input: Map<String, Any>): ToolResult {
        val service = AssissbotAccessibilityService.instance.value
            ?: return ToolResult(
                success = false,
                output = "AccessibilityService not active. Please enable 'Assissbot' under Settings → Accessibility → Installed services."
            )

        val action = input["action"] as? String

        // ── Stale-screen guard: never act on a screen that changed since the plan was made ──
        val plannedVersion = (input["screen_version"] as? Number)?.toLong()
        if (plannedVersion != null && action in MUTATING_ACTIONS) {
            val current = PerceptionHub.currentVersion
            if (current != 0L && plannedVersion != current) {
                return ToolResult(
                    false,
                    "STALE SCREEN: you planned against v$plannedVersion but the screen is now v$current. " +
                        "Changes since then: ${PerceptionHub.deltasSince(plannedVersion).flatMap { it.changes }
                            .take(4).joinToString(" ") { it.description }.ifBlank { "layout updated" }} " +
                        "Re-read the screen before acting."
                )
            }
        }

        return when (action) {

            "read", "observe" -> {
                val fresh = service.observe()
                    ?: return ToolResult(false, "No active window is readable right now.")
                PerceptionHub.ingest(fresh)
                val obs = PerceptionHub.latest.value ?: fresh
                lastReportedVersion = obs.version
                ToolResult(true, "Current screen:\n" + obs.toPrompt().take(3000))
            }

            "changes" -> {
                // Never reach back before the current task (no replay of earlier screens).
                val floor = PerceptionHub.sessionStartVersion
                val since = maxOf(floor, (input["since_version"] as? Number)?.toLong() ?: lastReportedVersion)
                val deltas = PerceptionHub.deltasSince(since)
                lastReportedVersion = PerceptionHub.currentVersion
                if (deltas.isEmpty()) ToolResult(true, "Nothing changed since v$since.")
                else ToolResult(true, deltas.joinToString("\n") { "v${it.toVersion}: ${it.narrate(maxItems = 4)}" })
            }

            "skipped" -> {
                val minor = PerceptionHub.skippedSince(PerceptionHub.sessionStartVersion)
                if (minor.isEmpty()) ToolResult(true, "Nothing was skipped.")
                else ToolResult(true, "Minor changes not mentioned earlier:\n" + minor.take(25).joinToString("\n") { "- ${it.description}" })
            }

            "actions" -> {
                val obs = PerceptionHub.latest.value
                    ?: service.observe()?.also { PerceptionHub.ingest(it) }
                    ?: return ToolResult(false, "No active window is readable right now.")
                val acts = obs.actionable
                if (acts.isEmpty()) ToolResult(true, "No interactive elements on this screen.")
                else ToolResult(true, "Available actions on v${obs.version}:\n" +
                    acts.take(40).mapIndexed { i, e -> "${i + 1}. ${e.describe()}" }.joinToString("\n"))
            }

            "click" -> {
                val query = input["query"] as? String
                    ?: return ToolResult(false, "Provide 'query' (text to click).")

                // Resolve with the SAME resolver the authorization policy used, then act on
                // exactly that element — never on a different node that shares the label.
                PerceptionHub.refresh()
                val target = PerceptionHub.resolveTarget(query).element
                    ?: return ToolResult(false, "Element '$query' not found on the current screen. Use 'read' to check what's visible.")
                authorizedMismatch(input, target)?.let { return it }

                if (service.clickExact(target)) {
                    return ToolResult(true, "Clicked ${target.describe()}")
                }
                // Fallback: gesture-tap the centre of the SAME element (text inside a
                // non-clickable child of a clickable parent).
                val ok = suspendCancellableCoroutine<Boolean> { cont ->
                    service.tapAt(target.bounds.centerX.toFloat(), target.bounds.centerY.toFloat()) { cont.resume(it) }
                }
                if (ok) ToolResult(true, "Tapped ${target.describe()} at (${target.bounds.centerX}, ${target.bounds.centerY})")
                else ToolResult(false, "Could not activate ${target.describe()}.")
            }

            "input" -> {
                val text = input["text"] as? String
                    ?: return ToolResult(false, "Provide 'text' to type.")
                val fieldHint = input["query"] as? String ?: ""
                PerceptionHub.refresh()
                val target = PerceptionHub.resolveTarget(fieldHint, editableOnly = true).element
                    ?: return ToolResult(false, "Could not find an editable field${if (fieldHint.isBlank()) "" else " matching '$fieldHint'"}. Tap a text field first.")
                authorizedMismatch(input, target)?.let { return it }
                if (service.inputExact(target, text)) ToolResult(true, "Typed '$text' into ${target.describe()}")
                else ToolResult(false, "Could not type into ${target.describe()}.")
            }

            "scroll" -> {
                val dir = input["direction"] as? String ?: "down"

                // 1. Try accessibility scroll (works when app exposes isScrollable=true)
                if (service.scroll(dir)) {
                    return ToolResult(true, "Scrolled $dir")
                }

                // 2. Fallback: gesture swipe. NOT in sensitive/commerce apps — a raw swipe there
                //    could be a slide-to-pay; scroll must stay as safe as it was authorized.
                val pkg = PerceptionHub.refresh()?.packageName
                if (SensitiveApps.isSensitive(pkg) || SensitiveApps.isCommerce(pkg)) {
                    return ToolResult(false, "This screen doesn't expose a scrollable list, and gesture scrolling is disabled in this app for safety.")
                }
                val swiped = suspendCancellableCoroutine<Boolean> { cont ->
                    service.swipe(dir) { cont.resume(it) }
                }
                if (swiped) ToolResult(true, "Scrolled $dir via gesture")
                else ToolResult(false, "Could not scroll $dir.")
            }

            "swipe" -> {
                val dir = input["direction"] as? String ?: "up"
                val ok = suspendCancellableCoroutine<Boolean> { cont ->
                    service.swipe(dir) { cont.resume(it) }
                }
                if (ok) ToolResult(true, "Swiped $dir")
                else ToolResult(false, "Swipe gesture cancelled.")
            }

            "tap" -> {
                val x = (input["x"] as? Number)?.toFloat()
                    ?: return ToolResult(false, "Provide 'x' coordinate.")
                val y = (input["y"] as? Number)?.toFloat()
                    ?: return ToolResult(false, "Provide 'y' coordinate.")
                // Coordinate taps are only allowed onto a visible, observed element.
                service.observe()?.let { PerceptionHub.ingest(it) }
                val target = PerceptionHub.elementAt(x.toInt(), y.toInt())
                    ?: return ToolResult(
                        false,
                        "No visible element at ($x, $y) on the current screen. Read the screen and target an element by label."
                    )
                authorizedMismatch(input, target)?.let { return it }
                val ok = suspendCancellableCoroutine<Boolean> { cont ->
                    service.tapAt(x, y) { cont.resume(it) }
                }
                if (ok) ToolResult(true, "Tapped ${target.describe()} at (${x.toInt()}, ${y.toInt()})")
                else ToolResult(false, "Tap at ($x, $y) failed.")
            }

            "back" -> {
                service.pressBack()
                delay(500) // wait for screen transition to complete
                ToolResult(true, "Pressed Back")
            }
            "home" -> {
                service.pressHome()
                delay(700) // wait for homescreen to fully load
                ToolResult(true, "Pressed Home")
            }
            "recents" -> {
                service.pressRecents()
                ToolResult(true, "Pressed Recents")
            }
            "notifications" -> {
                service.pressNotifications()
                ToolResult(true, "Opened notification shade")
            }

            else -> ToolResult(false, "Unknown action '$action'. Use: read, changes, skipped, actions, click, input, scroll, swipe, tap, back, home, recents")
        }
    }

    /**
     * If the harness bound this call to an authorized element, refuse when the live target
     * is not that same element (identity, label and bounds must all match).
     */
    private fun authorizedMismatch(input: Map<String, Any>, live: ScreenElement): ToolResult? {
        val key = input["__target_key"] as? String ?: return null
        val label = input["__target_label"] as? String
        val bounds = input["__target_bounds"] as? String
        val b = live.bounds
        val liveBounds = "${b.left},${b.top},${b.right},${b.bottom}"
        return if (live.key != key || (label != null && live.label != label) || (bounds != null && liveBounds != bounds))
            ToolResult(false, "TARGET CHANGED: the element authorized for this action is no longer the one on screen " +
                "(now: ${live.describe()}). Nothing was activated. Re-read the screen and re-plan.")
        else null
    }

    private companion object {
        val MUTATING_ACTIONS = setOf("click", "tap", "input", "scroll", "swipe")
    }
}
