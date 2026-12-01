package com.assissbot.app.domain.perception

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Delta Engine behaviour — acceptance scenarios 28, 29, 30, 31. */
class DeltaEngineTest {

    private fun el(key: String, label: String, role: ElementRole = ElementRole.TEXT, enabled: Boolean = true, clickable: Boolean = false) =
        ScreenElement(key = key, role = role, label = label, enabled = enabled, clickable = clickable)

    private fun obs(v: Long, vararg e: ScreenElement, pkg: String = "com.shop.app", title: String = "Checkout") =
        ScreenObservation(version = v, packageName = pkg, windowTitle = title, timestampMs = v, elements = e.toList())

    @Test
    fun announcesCheckoutPriceIncreaseWithDifference() { // scenario 31
        val before = obs(1, el("rid:total#1", "Total ₹199"), el("rid:pay#1", "Pay now", ElementRole.BUTTON, clickable = true))
        val after = obs(2, el("rid:total#1", "Total ₹239"), el("rid:pay#1", "Pay now", ElementRole.BUTTON, clickable = true))
        val d = DeltaEngine.diff(before, after)
        val price = d.changes.single { it.kind == ChangeKind.PRICE_CHANGED }
        assertEquals(Importance.HIGH, price.importance)
        assertTrue(price.description, price.description.contains("₹199") && price.description.contains("₹239"))
        assertTrue(price.description, price.description.contains("+₹40"))
        assertTrue(d.narrate().startsWith("Total increased"))
    }

    @Test
    fun suppressesUnchangedScreens() { // scenario 29
        val a = obs(1, el("rid:t#1", "Hello"), el("p:0.1", "World"))
        val b = obs(2, el("rid:t#1", "Hello"), el("p:0.1", "World"))
        assertTrue(DeltaEngine.diff(a, b).isEmpty)
    }

    @Test
    fun detectsNewDialogAndErrorAsHighImportance() { // scenario 28 / 16
        val a = obs(1, el("rid:t#1", "Enter amount"))
        val b = obs(
            2, el("rid:t#1", "Enter amount"),
            el("p:0.2", "Payment failed: insufficient balance"),
            el("p:0.3", "Are you sure?", ElementRole.DIALOG)
        )
        val kinds = DeltaEngine.diff(a, b).significant.map { it.kind }.toSet()
        assertTrue(kinds.contains(ChangeKind.ERROR_APPEARED))
        assertTrue(kinds.contains(ChangeKind.DIALOG_APPEARED))
    }

    @Test
    fun reportsAppTransition() {
        val a = obs(1, el("p:0", "Chats"), pkg = "com.whatsapp", title = "WhatsApp")
        val b = obs(2, el("p:0", "Alarms"), pkg = "com.google.android.deskclock", title = "Clock")
        val first = DeltaEngine.diff(a, b).changes.first()
        assertEquals(ChangeKind.WINDOW_CHANGED, first.kind)
        assertTrue(first.description.contains("Clock"))
    }

    @Test
    fun loadingFinishedWhenProgressDisappears() {
        val a = obs(1, el("p:0.1", "", ElementRole.PROGRESS), el("rid:x#1", "Results"))
        val b = obs(2, el("rid:x#1", "Results"))
        assertTrue(DeltaEngine.diff(a, b).changes.any { it.kind == ChangeKind.LOADING_FINISHED })
    }

    @Test
    fun minorChangesAreCountedNotDropped() { // scenario 30
        val a = obs(1, el("rid:a#1", "A"))
        val b = obs(2, el("rid:a#1", "A"), el("p:1", "x1"), el("p:2", "x2"), el("p:3", "x3"), el("p:4", "x4"), el("p:5", "x5"))
        val d = DeltaEngine.diff(a, b)
        assertEquals(5, d.minor.size)
        assertTrue(d.narrate(maxItems = 3), d.narrate(maxItems = 3).contains("2 more minor changes"))
    }

    @Test
    fun movedElementsAreNotReportedAsNew() {
        val a = obs(1, el("p:0.1", "Settings"))
        val b = obs(2, el("p:0.4", "Settings"))
        assertTrue(DeltaEngine.diff(a, b).isEmpty)
    }

    @Test
    fun buttonBecomingEnabledIsMediumImportance() {
        val a = obs(1, el("rid:go#1", "Continue", ElementRole.BUTTON, enabled = false, clickable = true))
        val b = obs(2, el("rid:go#1", "Continue", ElementRole.BUTTON, enabled = true, clickable = true))
        val c = DeltaEngine.diff(a, b).changes.single()
        assertEquals(ChangeKind.STATE_CHANGED, c.kind)
        assertEquals(Importance.MEDIUM, c.importance)
    }

    @Test
    fun parsesIndianRupeeVariants() {
        assertEquals(1299.0, DeltaEngine.parseMoney("Rs. 1,299")!!.amount, 0.001)
        assertEquals("₹", DeltaEngine.parseMoney("INR 50")!!.symbol)
        assertEquals(239.5, DeltaEngine.parseMoney("Total: ₹239.50")!!.amount, 0.001)
    }
}
