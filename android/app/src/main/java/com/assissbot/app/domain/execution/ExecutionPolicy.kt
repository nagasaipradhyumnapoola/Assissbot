package com.assissbot.app.domain.execution

/**
 * Assissbot Execution Engine — deterministic authorization policy.
 *
 * The AI *proposes* tool calls; this local, deterministic policy *validates* every one
 * BEFORE it runs. It is independent of the AI model: swapping providers never changes
 * what is allowed. Consequential/irreversible actions ALWAYS require explicit user
 * confirmation, regardless of autonomy level (hard invariant from the product spec).
 */

/** How much the agent may do on its own. */
enum class AutonomyLevel(val id: String, val displayName: String) {
    /** Explains and guides; executes only read-only observation automatically. */
    GUIDE("guide", "Guide"),
    /** Executes reversible navigation/actions; involves the user for decisions. */
    ASSIST("assist", "Assist"),
    /** Executes authorized workflows within boundaries; still confirms consequential. */
    DELEGATE("delegate", "Delegate");

    companion object {
        fun from(id: String?): AutonomyLevel =
            entries.firstOrNull { it.id == id } ?: ASSIST
    }
}

/** Risk classification of a single proposed action. */
enum class ActionRisk {
    /** Read-only observation. No side effects. */
    SAFE,
    /** Changes device/app state but is reversible / low-impact. */
    REVERSIBLE,
    /** Sends/pays/shares/deletes — externally visible or hard to undo. */
    CONSEQUENTIAL
}

/** The policy's verdict for a proposed action. */
enum class AuthorizationDecision { ALLOW, REQUIRE_CONFIRMATION, DENY }

data class PolicyResult(
    val risk: ActionRisk,
    val decision: AuthorizationDecision,
    val reason: String
)

/**
 * Observed context for screen actions, resolved from the Perception Engine.
 * @param foregroundPackage app currently on screen (null if unknown)
 * @param targetLabel label of the element a click/tap/input will hit (null if unresolved)
 */
data class ActionContext(
    val foregroundPackage: String? = null,
    val targetLabel: String? = null,
    /** The query matched more than one distinct element — the actual target is uncertain. */
    val targetAmbiguous: Boolean = false
)

object ExecutionPolicy {

    /** UI verbs whose activation is externally visible or hard to undo. */
    private val CONSEQUENTIAL_VERBS = Regex(
        """\b(send|pay|payment|transfer|confirm|buy|purchase|order|place order|checkout|book|""" +
            """submit|post|publish|share|delete|remove|uninstall|approve|accept|sign|subscribe|""" +
            """donate|withdraw|deposit|unlock|reset|erase|format|block|report|call)\b""",
        RegexOption.IGNORE_CASE
    )


    /**
     * Classify a proposed tool call by risk, grounded in the actual tool semantics and,
     * for screen actions, in what is actually on screen. Unknown tools fail safe.
     */
    fun classify(toolName: String, input: Map<String, Any>, context: ActionContext = ActionContext()): ActionRisk {
        val action = (input["action"] as? String)?.lowercase()?.trim()
        return when (toolName) {
            "control_screen" -> classifyScreenAction(action, input, context)
            "manage_memory" -> when (action) {
                "recall", "get", "read", "list" -> ActionRisk.SAFE
                else -> ActionRisk.REVERSIBLE   // remember/forget — local to the device
            }
            "clipboard" -> ActionRisk.REVERSIBLE
            "open_app" -> ActionRisk.REVERSIBLE
            "set_alarm" -> ActionRisk.REVERSIBLE
            "create_calendar_event" -> ActionRisk.REVERSIBLE
            "sms" -> when (action) {
                "read" -> ActionRisk.SAFE
                else -> ActionRisk.CONSEQUENTIAL   // sending an SMS leaves the device
            }
            "file_manager" -> when (action) {
                "read", "list" -> ActionRisk.SAFE
                // write can overwrite an existing file; share/delete leave the user's control
                else -> ActionRisk.CONSEQUENTIAL
            }
            // Opening a messaging app pre-filled still precedes a human-visible send.
            "send_whatsapp" -> ActionRisk.CONSEQUENTIAL
            // Unknown / future tools (payments, etc.) — fail safe.
            else -> ActionRisk.CONSEQUENTIAL
        }
    }

    private fun classifyScreenAction(action: String?, input: Map<String, Any>, ctx: ActionContext): ActionRisk {
        return when (action) {
            "read", "observe", "changes", "actions", "skipped" -> ActionRisk.SAFE
            // Leaving an app is always allowed — it is how you get OUT of a sensitive screen.
            "back", "home", "recents" -> ActionRisk.REVERSIBLE
            "notifications" -> ActionRisk.REVERSIBLE
            // Gestures: swipe-to-pay / slide-to-confirm exist, so gestures inside sensitive apps
            // are consequential.
            "scroll" ->
                if (SensitiveApps.isSensitive(ctx.foregroundPackage)) ActionRisk.CONSEQUENTIAL else ActionRisk.REVERSIBLE
            "swipe" ->
                if (SensitiveApps.isSensitive(ctx.foregroundPackage) || SensitiveApps.isCommerce(ctx.foregroundPackage))
                    ActionRisk.CONSEQUENTIAL else ActionRisk.REVERSIBLE
            "click", "tap", "input" -> {
                val label = listOfNotNull(
                    ctx.targetLabel,
                    input["query"] as? String,
                    if (action == "input") null else input["text"] as? String
                ).joinToString(" ")
                when {
                    // Unknown foreground app — cannot verify what this touches. Fail safe.
                    ctx.foregroundPackage.isNullOrBlank() -> ActionRisk.CONSEQUENTIAL
                    // In payment/banking/settings apps every interaction is consequential.
                    SensitiveApps.isSensitive(ctx.foregroundPackage) -> ActionRisk.CONSEQUENTIAL
                    // Query matches several elements — the real target is uncertain.
                    ctx.targetAmbiguous && action != "input" -> ActionRisk.CONSEQUENTIAL
                    // Activating a send/pay/delete/confirm control anywhere is consequential.
                    action != "input" && CONSEQUENTIAL_VERBS.containsMatchIn(label) -> ActionRisk.CONSEQUENTIAL
                    // Messaging / commerce apps: an unidentifiable tap could be send / one-tap buy.
                    (SensitiveApps.isMessaging(ctx.foregroundPackage) || SensitiveApps.isCommerce(ctx.foregroundPackage)) &&
                        action == "tap" && ctx.targetLabel.isNullOrBlank() -> ActionRisk.CONSEQUENTIAL
                    else -> ActionRisk.REVERSIBLE
                }
            }
            else -> ActionRisk.CONSEQUENTIAL   // unknown screen action — fail safe
        }
    }

    /**
     * Decide whether a proposed action may run under the given autonomy level,
     * taking into account any already-granted approval for this exact action.
     */
    fun authorize(
        toolName: String,
        input: Map<String, Any>,
        autonomy: AutonomyLevel,
        preApproved: Boolean,
        context: ActionContext = ActionContext()
    ): PolicyResult {
        val risk = classify(toolName, input, context)

        // Consequential actions ALWAYS require confirmation unless the user already
        // approved this exact action — regardless of autonomy level.
        if (risk == ActionRisk.CONSEQUENTIAL) {
            return if (preApproved)
                PolicyResult(risk, AuthorizationDecision.ALLOW, "User-approved consequential action.")
            else
                PolicyResult(
                    risk, AuthorizationDecision.REQUIRE_CONFIRMATION,
                    "Consequential action ($toolName) — needs explicit user confirmation before it runs."
                )
        }

        return when (autonomy) {
            AutonomyLevel.GUIDE -> when (risk) {
                ActionRisk.SAFE -> PolicyResult(risk, AuthorizationDecision.ALLOW, "Read-only observation.")
                else -> if (preApproved)
                    PolicyResult(risk, AuthorizationDecision.ALLOW, "User-approved.")
                else PolicyResult(
                    risk, AuthorizationDecision.REQUIRE_CONFIRMATION,
                    "Guide mode only observes automatically; confirm to act."
                )
            }
            AutonomyLevel.ASSIST, AutonomyLevel.DELEGATE ->
                PolicyResult(risk, AuthorizationDecision.ALLOW, "Reversible action within autonomy level.")
        }
    }

    /**
     * Stable, unambiguous signature identifying an action, used to match a granted approval.
     * Every part is length-prefixed, so values containing separators ("a,b=c") can never make
     * two different inputs serialize to the same string. Internal "__" keys are skipped.
     */
    fun signature(toolName: String, input: Map<String, Any>): String {
        fun part(s: String) = "${s.length}:$s"
        val body = input.keys.filterNot { it.startsWith("__") }.sorted()
            .joinToString("") { k -> part(k) + part(input[k].toString()) }
        return part(toolName) + body
    }

    /**
     * An approval token: the action signature bound to the exact app and element the user
     * saw on the confirmation card. A different window or element yields a different token.
     */
    fun approvalToken(signature: String, foregroundPackage: String?, elementKey: String?): String {
        fun part(s: String) = "${s.length}:$s"
        return part(signature) + part(foregroundPackage ?: "-") + part(elementKey ?: "-")
    }
}
