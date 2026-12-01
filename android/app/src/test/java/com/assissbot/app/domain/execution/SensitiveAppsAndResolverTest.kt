package com.assissbot.app.domain.execution

import com.assissbot.app.domain.perception.Bounds
import com.assissbot.app.domain.perception.ElementRole
import com.assissbot.app.domain.perception.PerceptionHub
import com.assissbot.app.domain.perception.ScreenElement
import com.assissbot.app.domain.perception.ScreenObservation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Privacy redaction (scenario 36) and policy/executor target agreement. */
class SensitiveAppsAndResolverTest {

    @Before
    fun reset() = PerceptionHub.reset()

    @Test
    fun redactsOneTimeCodesButKeepsAmounts() {
        assertEquals("Your OTP is •••• for login", SensitiveApps.redact("Your OTP is 482913 for login"))
        assertEquals("Total ₹1,299", SensitiveApps.redact("Total ₹1,299"))
        assertEquals("•••• (hidden)", SensitiveApps.redact("4821", isInputValue = true))
        assertEquals("Ravi Kumar", SensitiveApps.redact("Ravi Kumar", isInputValue = true))
    }

    @Test
    fun redactsBareCodeWordingAndWindowForcedNumbers() {
        assertEquals("Use code •••• to log in", SensitiveApps.redact("Use code 7731 to log in"))
        // Sibling node with no wording of its own is masked when the window is forced.
        assertEquals("•••• ", SensitiveApps.redact("839201 ", force = true))
        assertTrue(SensitiveApps.isCodeSurface("com.google.android.apps.messaging"))
    }

    @Test
    fun commerceAppsGateBlindTapsAndSwipes_butAllowLabelledNavigation() {
        val amazon = "in.amazon.mShop.android.shopping"
        assertEquals(ActionRisk.CONSEQUENTIAL,
            ExecutionPolicy.classify("control_screen", mapOf("action" to "tap", "x" to 1, "y" to 2), ActionContext(amazon, null)))
        assertEquals(ActionRisk.CONSEQUENTIAL,
            ExecutionPolicy.classify("control_screen", mapOf("action" to "swipe"), ActionContext(amazon)))
        assertEquals(ActionRisk.CONSEQUENTIAL,
            ExecutionPolicy.classify("control_screen", mapOf("action" to "click", "query" to "Buy Now"), ActionContext(amazon, "Buy Now")))
        assertEquals(ActionRisk.REVERSIBLE,
            ExecutionPolicy.classify("control_screen", mapOf("action" to "click", "query" to "Search"), ActionContext(amazon, "Search")))
    }

    @Test
    fun paymentAppsArePrivate_shoppingAppsAreNot() {
        assertTrue(SensitiveApps.isPrivate("com.phonepe.app"))
        assertTrue(SensitiveApps.isPrivate("com.somebank.mobile"))
        assertFalse(SensitiveApps.isPrivate("in.amazon.mShop.android.shopping"))
    }

    @Test
    fun unknownForegroundMakesScreenActionsConsequential() {
        val r = ExecutionPolicy.classify("control_screen", mapOf("action" to "click", "query" to "Chats"), ActionContext(null, "Chats"))
        assertEquals(ActionRisk.CONSEQUENTIAL, r)
    }

    @Test
    fun ambiguousClickTargetIsConsequential() {
        val r = ExecutionPolicy.classify(
            "control_screen", mapOf("action" to "click", "query" to "OK"),
            ActionContext("com.example.app", "OK", targetAmbiguous = true)
        )
        assertEquals(ActionRisk.CONSEQUENTIAL, r)
    }

    @Test
    fun swipeInsidePaymentAppIsConsequential_backIsNot() {
        val ctx = ActionContext("net.one97.paytm")
        assertEquals(ActionRisk.CONSEQUENTIAL, ExecutionPolicy.classify("control_screen", mapOf("action" to "swipe"), ctx))
        assertEquals(ActionRisk.REVERSIBLE, ExecutionPolicy.classify("control_screen", mapOf("action" to "back"), ctx))
    }

    private fun btn(key: String, label: String, l: Int) =
        ScreenElement(key, ElementRole.BUTTON, label, bounds = Bounds(l, 0, l + 100, 50), clickable = true)

    @Test
    fun resolverPrefersExactLabelAndFlagsDuplicates() {
        PerceptionHub.ingest(
            ScreenObservation(1, "com.example", "", 0, listOf(btn("a", "Send feedback", 0), btn("b", "Send", 200)))
        )
        val exact = PerceptionHub.resolveTarget("send")
        assertEquals("Send", exact.element!!.label)
        assertFalse(exact.ambiguous)

        PerceptionHub.ingest(
            ScreenObservation(2, "com.example", "", 0, listOf(btn("a", "Delete", 0), btn("b", "Delete", 200)))
        )
        assertTrue(PerceptionHub.resolveTarget("delete").ambiguous)
        assertNull(PerceptionHub.resolveTarget("nonexistent").element)
    }
}
