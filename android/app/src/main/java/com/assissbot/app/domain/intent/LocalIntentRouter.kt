package com.assissbot.app.domain.intent

/**
 * Deterministic, on-device command recognition. Handles simple, unambiguous commands
 * WITHOUT any AI call, so they are instant and work offline. Anything else → null →
 * the full reasoning pipeline. Matching is deliberately conservative: a whole-utterance
 * match only, never a substring of a longer objective ("open WhatsApp and message Ravi"
 * is NOT a local command).
 */
sealed class LocalCommand {
    data object Stop : LocalCommand()
    data object Repeat : LocalCommand()
    data object Back : LocalCommand()
    data object Home : LocalCommand()
    data object WhatChanged : LocalCommand()
    data object WhatSkipped : LocalCommand()
    data object ReadEverything : LocalCommand()
    data object WhatActions : LocalCommand()
    data class OpenApp(val appName: String) : LocalCommand()
}

object LocalIntentRouter {

    private fun norm(s: String) = s.lowercase()
        .replace(Regex("[.!?,।]+"), " ")
        .replace(Regex("\\b(please|pls|plz|assissbot|hey|ok|okay|now|just|kripya|zara)\\b"), " ")
        .replace(Regex("\\s+"), " ")
        .trim()

    private val STOP = Regex("^(stop|cancel|stop it|cancel it|stop that|abort|quit|ruko|ruk jao|band karo|bas|rukiye|aapu|aagu|niruthu|aapandi)$")
    private val REPEAT = Regex("^(repeat|repeat that|say that again|again|phir se bolo|dobara bolo|fir se|malli cheppu|marupadiyum sollu)$")
    private val BACK = Regex("^(go back|back|wapas|peeche|wapas jao|venakki|pinnadi)$")
    private val HOME = Regex("^(go home|home|home screen|go to home screen|ghar|home par jao)$")
    private val CHANGED = Regex("^(what changed|what's changed|what has changed|kya badla|kya change hua|emi maarindi)$")
    private val SKIPPED = Regex("^(what did you skip|what did you miss|what was skipped|what else|aur kya hai)$")
    private val READ_ALL = Regex("^(read everything|read all|read the screen|read the whole screen|read full screen|sab padho|poora padho|screen padho)$")
    private val ACTIONS = Regex("^(what can i do|what actions are available|what can i tap|what are my options|kya kar sakta hoon)$")
    private val OPEN = Regex("^(open|launch|start|kholo|khol do|open karo|teruvu)\\s+(.{2,40})$")
    private val OPEN_SUFFIX = Regex("^(.{2,40})\\s+(kholo|khol do|open karo|kholiye|teruvu|open)$")

    fun match(utterance: String): LocalCommand? {
        val t = norm(utterance)
        if (t.isEmpty()) return null
        return when {
            STOP.matches(t) -> LocalCommand.Stop
            REPEAT.matches(t) -> LocalCommand.Repeat
            BACK.matches(t) -> LocalCommand.Back
            HOME.matches(t) -> LocalCommand.Home
            CHANGED.matches(t) -> LocalCommand.WhatChanged
            SKIPPED.matches(t) -> LocalCommand.WhatSkipped
            READ_ALL.matches(t) -> LocalCommand.ReadEverything
            ACTIONS.matches(t) -> LocalCommand.WhatActions
            else -> openApp(t)
        }
    }

    private fun openApp(t: String): LocalCommand? {
        val name = OPEN.find(t)?.groupValues?.get(2) ?: OPEN_SUFFIX.find(t)?.groupValues?.get(1) ?: return null
        val clean = name.removePrefix("the ").removeSuffix(" app").trim()
        // Multi-step objectives are not local commands.
        if (Regex("\\b(and|then|aur|phir|to|send|message|call|search|pay|book|order)\\b").containsMatchIn(clean)) return null
        if (clean.split(' ').size > 3) return null
        return LocalCommand.OpenApp(clean.split(' ').joinToString(" ") { it.replaceFirstChar(Char::uppercase) })
    }
}
