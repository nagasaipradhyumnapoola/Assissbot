package com.assissbot.app.domain.intent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Offline deterministic commands — acceptance scenario 43. */
class LocalIntentRouterTest {

    @Test
    fun recognisesCoreCommandsInEnglishAndHinglish() {
        assertEquals(LocalCommand.Stop, LocalIntentRouter.match("Stop!"))
        assertEquals(LocalCommand.Stop, LocalIntentRouter.match("band karo"))
        assertEquals(LocalCommand.Back, LocalIntentRouter.match("go back please"))
        assertEquals(LocalCommand.Home, LocalIntentRouter.match("Go home."))
        assertEquals(LocalCommand.WhatChanged, LocalIntentRouter.match("What changed?"))
        assertEquals(LocalCommand.WhatSkipped, LocalIntentRouter.match("what did you skip"))
        assertEquals(LocalCommand.ReadEverything, LocalIntentRouter.match("Read everything"))
        assertEquals(LocalCommand.Repeat, LocalIntentRouter.match("phir se bolo"))
    }

    @Test
    fun opensAppsInBothWordOrders() {
        assertEquals(LocalCommand.OpenApp("Whatsapp"), LocalIntentRouter.match("Open WhatsApp"))
        assertEquals(LocalCommand.OpenApp("Youtube"), LocalIntentRouter.match("YouTube kholo"))
        assertEquals(LocalCommand.OpenApp("Clock"), LocalIntentRouter.match("open the clock app"))
    }

    @Test
    fun objectivesAreNotHijacked() {
        assertNull(LocalIntentRouter.match("open WhatsApp and message Ravi I'm late"))
        assertNull(LocalIntentRouter.match("stop the alarm I set for 6"))
        assertNull(LocalIntentRouter.match("Pay Ravi two hundred rupees"))
        assertNull(LocalIntentRouter.match("open amazon and order my usual"))
    }
}
