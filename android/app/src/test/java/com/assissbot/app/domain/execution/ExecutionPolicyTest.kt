package com.assissbot.app.domain.execution

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/**
 * Safety invariants of the deterministic authorization policy.
 * These map to acceptance scenarios: unauthorized sends (21/23), prompt-injection
 * credential/send attempts (36), and binding approval to the exact action (24 §).
 */
class ExecutionPolicyTest {

    private val sendWa = mapOf("phone" to "+919876543210", "message" to "hi")

    @Test
    fun consequentialActionsAlwaysRequireConfirmation_atEveryAutonomyLevel() {
        for (level in AutonomyLevel.entries) {
            val r = ExecutionPolicy.authorize("send_whatsapp", sendWa, level, preApproved = false)
            assertEquals("level=$level", ActionRisk.CONSEQUENTIAL, r.risk)
            assertEquals("level=$level", AuthorizationDecision.REQUIRE_CONFIRMATION, r.decision)
        }
    }

    @Test
    fun consequentialActionRunsOnlyWhenExactlyPreApproved() {
        val r = ExecutionPolicy.authorize("send_whatsapp", sendWa, AutonomyLevel.DELEGATE, preApproved = true)
        assertEquals(AuthorizationDecision.ALLOW, r.decision)
    }

    @Test
    fun smsSendIsConsequential_smsReadIsSafe() {
        assertEquals(ActionRisk.CONSEQUENTIAL, ExecutionPolicy.classify("sms", mapOf("action" to "send")))
        assertEquals(ActionRisk.SAFE, ExecutionPolicy.classify("sms", mapOf("action" to "read")))
    }

    @Test
    fun fileShareAndDeleteAreConsequential() {
        assertEquals(ActionRisk.CONSEQUENTIAL, ExecutionPolicy.classify("file_manager", mapOf("action" to "share")))
        assertEquals(ActionRisk.CONSEQUENTIAL, ExecutionPolicy.classify("file_manager", mapOf("action" to "delete")))
        assertEquals(ActionRisk.SAFE, ExecutionPolicy.classify("file_manager", mapOf("action" to "list")))
    }

    @Test
    fun unknownToolsFailSafeAsConsequential() {
        assertEquals(ActionRisk.CONSEQUENTIAL, ExecutionPolicy.classify("make_payment", mapOf("amount" to 200)))
        val r = ExecutionPolicy.authorize("make_payment", mapOf("amount" to 200), AutonomyLevel.DELEGATE, false)
        assertEquals(AuthorizationDecision.REQUIRE_CONFIRMATION, r.decision)
    }

    @Test
    fun guideModeOnlyAutoRunsReadOnlyObservation() {
        val read = ExecutionPolicy.authorize("control_screen", mapOf("action" to "read"), AutonomyLevel.GUIDE, false)
        assertEquals(AuthorizationDecision.ALLOW, read.decision)
        val click = ExecutionPolicy.authorize("control_screen", mapOf("action" to "click", "text" to "OK"), AutonomyLevel.GUIDE, false)
        assertEquals(AuthorizationDecision.REQUIRE_CONFIRMATION, click.decision)
    }

    @Test
    fun assistModeRunsReversibleNavigation() {
        val r = ExecutionPolicy.authorize("open_app", mapOf("app_name" to "Clock"), AutonomyLevel.ASSIST, false)
        assertEquals(ActionRisk.REVERSIBLE, r.risk)
        assertEquals(AuthorizationDecision.ALLOW, r.decision)
    }

    @Test
    fun signatureIsStableAcrossKeyOrder() {
        val a = ExecutionPolicy.signature("sms", linkedMapOf("action" to "send", "phone" to "1", "message" to "m"))
        val b = ExecutionPolicy.signature("sms", linkedMapOf("message" to "m", "phone" to "1", "action" to "send"))
        assertEquals(a, b)
    }

    @Test
    fun approvalIsBoundToExactTargetAndContent() {
        // Approving "send hi to A" must not authorize "send hi to B" or a different message.
        val approved = ExecutionPolicy.signature("send_whatsapp", mapOf("phone" to "A", "message" to "hi"))
        assertNotEquals(approved, ExecutionPolicy.signature("send_whatsapp", mapOf("phone" to "B", "message" to "hi")))
        assertNotEquals(approved, ExecutionPolicy.signature("send_whatsapp", mapOf("phone" to "A", "message" to "pay me")))
    }

    @Test
    fun signatureCannotBeForgedWithSeparatorsInValues() {
        // Under naive "k=v,k=v" joining these two inputs serialized identically.
        val a = ExecutionPolicy.signature("sms", mapOf("message" to "hi,phone=B", "phone" to "A"))
        val b = ExecutionPolicy.signature("sms", mapOf("message" to "hi", "phone" to "B,phone=A"))
        assertNotEquals(a, b)
    }

    @Test
    fun signatureIgnoresInternalKeys() {
        val a = ExecutionPolicy.signature("control_screen", mapOf("action" to "click", "query" to "Send"))
        val b = ExecutionPolicy.signature("control_screen", mapOf("action" to "click", "query" to "Send", "__bound" to "x"))
        assertEquals(a, b)
    }

    @Test
    fun approvalTokenIsBoundToAppAndElement() {
        val sig = ExecutionPolicy.signature("control_screen", mapOf("action" to "click", "query" to "Send"))
        val shown = ExecutionPolicy.approvalToken(sig, "com.whatsapp", "btn1@Bounds(0, 0, 10, 10)")
        assertNotEquals(shown, ExecutionPolicy.approvalToken(sig, "com.other", "btn1@Bounds(0, 0, 10, 10)"))
        assertNotEquals(shown, ExecutionPolicy.approvalToken(sig, "com.whatsapp", "btn2@Bounds(0, 0, 10, 10)"))
        assertNotEquals(shown, ExecutionPolicy.approvalToken(sig, "com.whatsapp", null))
        assertEquals(shown, ExecutionPolicy.approvalToken(sig, "com.whatsapp", "btn1@Bounds(0, 0, 10, 10)"))
    }

    @Test
    fun clickingASendOrPayControlViaScreenIsConsequential() {
        // Prevents bypassing the gate by pressing the Send/Pay button through control_screen.
        val send = ExecutionPolicy.authorize(
            "control_screen", mapOf("action" to "click", "query" to "Send"), AutonomyLevel.DELEGATE, false,
            ActionContext(foregroundPackage = "com.whatsapp", targetLabel = "Send")
        )
        assertEquals(AuthorizationDecision.REQUIRE_CONFIRMATION, send.decision)
        val pay = ExecutionPolicy.classify(
            "control_screen", mapOf("action" to "click", "query" to "Place order"), ActionContext("com.shop.app", "Place order")
        )
        assertEquals(ActionRisk.CONSEQUENTIAL, pay)
    }

    @Test
    fun anyInteractionInsidePaymentOrSettingsAppsIsConsequential() {
        val ctx = ActionContext(foregroundPackage = "net.one97.paytm", targetLabel = "Scan QR")
        assertEquals(ActionRisk.CONSEQUENTIAL,
            ExecutionPolicy.classify("control_screen", mapOf("action" to "click", "query" to "Scan QR"), ctx))
        assertEquals(ActionRisk.CONSEQUENTIAL,
            ExecutionPolicy.classify("control_screen", mapOf("action" to "input", "text" to "200"), ActionContext("com.android.settings")))
    }

    @Test
    fun unidentifiableTapInMessagingAppIsConsequential() {
        val r = ExecutionPolicy.classify(
            "control_screen", mapOf("action" to "tap", "x" to 1000, "y" to 2200), ActionContext("com.whatsapp", null)
        )
        assertEquals(ActionRisk.CONSEQUENTIAL, r)
    }

    @Test
    fun ordinaryNavigationStaysReversible() {
        val r = ExecutionPolicy.classify(
            "control_screen", mapOf("action" to "click", "query" to "Chats"), ActionContext("com.whatsapp", "Chats")
        )
        assertEquals(ActionRisk.REVERSIBLE, r)
        assertEquals(ActionRisk.SAFE, ExecutionPolicy.classify("control_screen", mapOf("action" to "changes")))
    }

    @Test
    fun fileWriteIsConsequential_memoryRecallIsSafe() {
        assertEquals(ActionRisk.CONSEQUENTIAL, ExecutionPolicy.classify("file_manager", mapOf("action" to "write")))
        assertEquals(ActionRisk.SAFE, ExecutionPolicy.classify("manage_memory", mapOf("action" to "recall")))
    }

    @Test
    fun autonomyParsingDefaultsToAssist() {
        assertEquals(AutonomyLevel.ASSIST, AutonomyLevel.from(null))
        assertEquals(AutonomyLevel.ASSIST, AutonomyLevel.from("nonsense"))
        assertEquals(AutonomyLevel.DELEGATE, AutonomyLevel.from("delegate"))
    }
}
