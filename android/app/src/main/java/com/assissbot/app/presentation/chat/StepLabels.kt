package com.assissbot.app.presentation.chat

/** Plain-language, spoken-friendly labels for actions the agent is taking. */
object StepLabels {

    fun describe(tool: String, input: Map<String, Any>): String {
        val action = (input["action"] as? String)?.lowercase()
        fun q(key: String) = (input[key] as? String)?.takeIf { it.isNotBlank() }
        return when (tool) {
            "open_app" -> "Opening ${q("app_name") ?: q("package_name") ?: "app"}"
            "control_screen" -> when (action) {
                "read", "observe" -> "Reading the screen"
                "changes" -> "Checking what changed"
                "skipped" -> "Collecting skipped details"
                "actions" -> "Finding available actions"
                "click" -> "Tapping “${q("query") ?: "item"}”"
                "tap" -> "Tapping on screen"
                "input" -> "Typing${q("query")?.let { " into “$it”" } ?: ""}"
                "scroll" -> "Scrolling ${q("direction") ?: "down"}"
                "swipe" -> "Swiping ${q("direction") ?: ""}".trim()
                "back" -> "Going back"
                "home" -> "Going to the home screen"
                "recents" -> "Opening recent apps"
                else -> "Working on screen"
            }
            "send_whatsapp" -> "Preparing WhatsApp message"
            "sms" -> if (action == "read") "Reading messages" else "Sending SMS"
            "set_alarm" -> if (input.containsKey("timer_seconds")) "Setting a timer" else "Setting an alarm"
            "create_calendar_event" -> "Adding “${q("title") ?: "event"}” to calendar"
            "manage_memory" -> when (action) {
                "remember" -> "Saving to memory"
                "forget" -> "Removing from memory"
                else -> "Checking memory"
            }
            "clipboard" -> if (action == "paste") "Pasting" else "Copying"
            "file_manager" -> when (action) {
                "list" -> "Listing files"
                "read" -> "Reading ${q("filename") ?: "file"}"
                "write" -> "Saving ${q("filename") ?: "file"}"
                "share" -> "Sharing ${q("filename") ?: "file"}"
                "delete" -> "Deleting ${q("filename") ?: "file"}"
                else -> "Working with files"
            }
            else -> tool.replace('_', ' ').replaceFirstChar { it.uppercase() }
        }
    }

    /** Label for a persisted TOOL message ("tool: output"). */
    fun forTranscript(toolName: String?, content: String): String {
        val output = content.substringAfter(": ", content)
        return when {
            output.startsWith("⏸") -> "Waiting for your confirmation"
            output.startsWith("⛔") -> "Blocked by safety policy"
            else -> output.lineSequence().first().take(120)
        }
    }
}
