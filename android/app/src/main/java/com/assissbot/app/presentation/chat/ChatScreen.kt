package com.assissbot.app.presentation.chat

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material.icons.outlined.VolumeOff
import androidx.compose.material.icons.outlined.VolumeUp
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import com.assissbot.app.data.model.Message
import com.assissbot.app.data.model.MessageRole
import com.assissbot.app.presentation.voice.VoiceInputManager
import com.assissbot.app.ui.components.AssissbotButton
import com.assissbot.app.ui.components.AssissbotMark
import com.assissbot.app.ui.components.ButtonKind
import com.assissbot.app.ui.components.HairlineCard
import com.assissbot.app.ui.components.OrbState
import com.assissbot.app.ui.components.Reveal
import com.assissbot.app.ui.components.SectionLabel
import com.assissbot.app.ui.components.StatusPill
import com.assissbot.app.ui.components.VoiceOrb
import com.assissbot.app.ui.theme.Assissbot
import com.assissbot.app.ui.theme.Motion
import com.assissbot.app.ui.theme.Space
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    onNavigateToSettings: () -> Unit,
    viewModel: ChatViewModel = hiltViewModel()
) {
    val ui by viewModel.uiState.collectAsState()
    val voice = viewModel.voiceInputManager
    val stt by voice.sttState.collectAsState()
    val amplitude by voice.amplitude.collectAsState()
    val speaking by voice.isSpeaking.collectAsState()
    val partial by voice.partialTranscript.collectAsState()
    val voiceError by voice.lastError.collectAsState()
    val engine by voice.engineInUse.collectAsState()
    val ttsOn by voice.ttsEnabled.collectAsState()
    val userName by viewModel.userName.collectAsState()
    val providerName by viewModel.providerName.collectAsState()
    val sessions by viewModel.sessionPreviews.collectAsState()

    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    var input by rememberSaveable { mutableStateOf("") }
    var showHistory by remember { mutableStateOf(false) }

    val micPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) viewModel.startVoiceInput()
    }

    fun onOrbTap() {
        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
        when {
            ui.isLoading || stt == VoiceInputManager.SttState.LISTENING || speaking -> viewModel.stopAgent()
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED ->
                viewModel.startVoiceInput()
            else -> micPermission.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    val orbState = when {
        ui.pendingAuthorization != null -> OrbState.AWAITING
        stt == VoiceInputManager.SttState.LISTENING -> OrbState.LISTENING
        stt == VoiceInputManager.SttState.PROCESSING || ui.isLoading -> OrbState.PROCESSING
        speaking -> OrbState.SPEAKING
        ui.phase == AgentPhase.FAILED -> OrbState.ERROR
        else -> OrbState.IDLE
    }

    val statusText: String? = when {
        stt == VoiceInputManager.SttState.LISTENING -> if (partial.isNotBlank()) partial else "Listening…"
        stt == VoiceInputManager.SttState.PROCESSING -> "Transcribing…"
        ui.pendingAuthorization != null -> "Waiting for your confirmation"
        ui.phase == AgentPhase.EXECUTING -> ui.liveStep ?: "Executing…"
        ui.phase == AgentPhase.UNDERSTANDING && ui.isLoading -> "Understanding…"
        speaking -> "Speaking"
        else -> null
    }

    // Auto-scroll to the newest message.
    val listState = rememberLazyListState()
    LaunchedEffect(ui.messages.size) {
        if (ui.messages.isNotEmpty()) listState.animateScrollToItem(ui.messages.size - 1)
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
    ) {
        // ── Top bar ───────────────────────────────────────────────────────────
        Row(
            Modifier.fillMaxWidth().padding(start = Space.md, end = Space.xxs, top = Space.xs),
            verticalAlignment = Alignment.CenterVertically
        ) {
            AssissbotMark(20.dp)
            Spacer(Modifier.width(Space.xs))
            Text("Assissbot", style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.width(Space.xs))
            StatusPill(
                text = if (engine == VoiceInputManager.Engine.CLOUD) "$providerName · Sarvam voice" else providerName,
                dot = if (ui.isAccessibilityEnabled) Assissbot.state.verified else Assissbot.state.textFaint
            )
            Spacer(Modifier.weight(1f))
            IconButton(onClick = { viewModel.toggleTts() }) {
                Icon(
                    if (ttsOn) Icons.Outlined.VolumeUp else Icons.Outlined.VolumeOff,
                    contentDescription = if (ttsOn) "Spoken replies on" else "Spoken replies off"
                )
            }
            IconButton(onClick = { showHistory = true }) { Icon(Icons.Outlined.History, "Conversation history") }
            IconButton(onClick = onNavigateToSettings) { Icon(Icons.Outlined.Settings, "Settings") }
        }

        // ── Screen-control banner ────────────────────────────────────────────
        Reveal(visible = !ui.isAccessibilityEnabled) {
            HairlineCard(Modifier.fillMaxWidth().padding(horizontal = Space.md, vertical = Space.xs)) {
                Text("Screen control is off", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(2.dp))
                Text(
                    "Assissbot can talk, but can't read or act inside other apps until you turn on its accessibility service.",
                    style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textMuted
                )
                Spacer(Modifier.height(Space.sm))
                AssissbotButton(
                    "Turn on screen control",
                    onClick = { context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) },
                    kind = ButtonKind.SECONDARY,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        // ── Conversation / home ──────────────────────────────────────────────
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (ui.messages.isEmpty()) {
                HomeHero(userName = userName, onSuggestion = { viewModel.sendMessage(it) })
            } else {
                LazyColumn(
                    state = listState,
                    contentPadding = PaddingValues(horizontal = Space.md, vertical = Space.md),
                    verticalArrangement = Arrangement.spacedBy(Space.sm),
                    modifier = Modifier.fillMaxSize()
                ) {
                    items(ui.messages, key = { it.id }) { msg -> MessageRow(msg) }
                }
            }
        }

        // ── Confirmation (authorization gate) ────────────────────────────────
        Reveal(visible = ui.pendingAuthorization != null) {
            ui.pendingAuthorization?.let { p ->
                ConfirmationCard(
                    pending = p,
                    onConfirm = { haptics.performHapticFeedback(HapticFeedbackType.LongPress); viewModel.approvePendingAction() },
                    onDeny = { viewModel.denyPendingAction() }
                )
            }
        }

        // ── Live status strip + global STOP ──────────────────────────────────
        Reveal(visible = statusText != null || ui.error != null || voiceError != null) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = Space.md, vertical = Space.xxs),
                verticalAlignment = Alignment.CenterVertically
            ) {
                val msg = statusText ?: ui.error ?: voiceError ?: ""
                val isErr = statusText == null
                Box(
                    Modifier.size(8.dp).clip(CircleShape).background(
                        when {
                            isErr -> Assissbot.state.failed
                            ui.pendingAuthorization != null -> Assissbot.state.awaiting
                            else -> MaterialTheme.colorScheme.onBackground
                        }
                    )
                )
                Spacer(Modifier.width(Space.xs))
                AnimatedContent(
                    targetState = msg,
                    transitionSpec = { fadeIn(tween(Motion.FAST_MS)) togetherWith fadeOut(tween(Motion.EXIT_MS)) },
                    label = "status",
                    modifier = Modifier.weight(1f)
                ) { text ->
                    Text(
                        text, style = MaterialTheme.typography.bodyMedium,
                        color = if (isErr) Assissbot.state.failed else Assissbot.state.textMuted,
                        maxLines = 2, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
                    )
                }
                if (statusText != null) {
                    Spacer(Modifier.width(Space.xs))
                    AssissbotButton("Stop", onClick = { viewModel.stopAgent() }, kind = ButtonKind.DANGER, icon = Icons.Outlined.Stop)
                } else {
                    IconButton(onClick = { viewModel.clearError() }) { Icon(Icons.Outlined.Close, "Dismiss") }
                }
            }
        }

        // ── Composer: text + voice orb ───────────────────────────────────────
        Row(
            Modifier.fillMaxWidth().padding(start = Space.md, end = Space.xs, bottom = Space.xs),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                Modifier
                    .weight(1f)
                    .heightIn(min = 52.dp)
                    .clip(RoundedCornerShape(18.dp))
                    .background(MaterialTheme.colorScheme.surfaceContainer)
                    .border(1.dp, Assissbot.state.hairline, RoundedCornerShape(18.dp))
                    .padding(horizontal = Space.md, vertical = 14.dp),
                contentAlignment = Alignment.CenterStart
            ) {
                if (input.isEmpty()) {
                    Text("Ask or tell Assissbot…", style = MaterialTheme.typography.bodyLarge, color = Assissbot.state.textFaint)
                }
                BasicTextField(
                    value = input,
                    onValueChange = { input = it },
                    textStyle = MaterialTheme.typography.bodyLarge.copy(color = MaterialTheme.colorScheme.onSurface),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.onSurface),
                    maxLines = 5,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = {
                        if (input.isNotBlank()) { viewModel.sendMessage(input.trim()); input = "" }
                    }),
                    modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Message to Assissbot" }
                )
            }
            if (input.isNotBlank()) {
                IconButton(
                    onClick = { viewModel.sendMessage(input.trim()); input = "" },
                    modifier = Modifier.padding(start = Space.xs).size(52.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary)
                ) {
                    Icon(Icons.AutoMirrored.Outlined.Send, "Send", tint = MaterialTheme.colorScheme.onPrimary)
                }
            } else {
                VoiceOrb(
                    state = orbState,
                    amplitude = amplitude,
                    onClick = ::onOrbTap,
                    size = 56.dp,
                    contentDescription = when (orbState) {
                        OrbState.LISTENING -> "Stop listening"
                        OrbState.PROCESSING, OrbState.SPEAKING -> "Stop Assissbot"
                        else -> "Talk to Assissbot"
                    }
                )
            }
        }
    }

    if (showHistory) {
        ModalBottomSheet(
            onDismissRequest = { showHistory = false },
            containerColor = MaterialTheme.colorScheme.surfaceContainer
        ) {
            Column(Modifier.padding(horizontal = Space.md).padding(bottom = Space.xxl)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Conversations", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                    AssissbotButton("New", onClick = { viewModel.startNewSession(); showHistory = false },
                        kind = ButtonKind.SECONDARY, icon = Icons.Outlined.Add)
                }
                Spacer(Modifier.height(Space.md))
                if (sessions.isEmpty()) {
                    Text("No conversations yet.", color = Assissbot.state.textFaint, style = MaterialTheme.typography.bodyMedium)
                }
                sessions.forEach { s ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 56.dp)
                            .clickable { viewModel.loadSession(s.sessionId); showHistory = false }
                            .padding(vertical = Space.xs),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(s.content, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyLarge)
                            Text(
                                SimpleDateFormat("d MMM, HH:mm", Locale.getDefault()).format(Date(s.timestamp)),
                                style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint
                            )
                        }
                        IconButton(onClick = { viewModel.deleteSession(s.sessionId) }) {
                            Icon(Icons.Outlined.DeleteOutline, "Delete conversation")
                        }
                    }
                }
            }
        }
    }
}

// ── Home (empty state) ──────────────────────────────────────────────────────

@Composable
private fun HomeHero(userName: String, onSuggestion: (String) -> Unit) {
    val now = remember { Calendar.getInstance() }
    val hour = now.get(Calendar.HOUR_OF_DAY)
    val greet = when (hour) { in 5..11 -> "Good morning"; in 12..16 -> "Good afternoon"; else -> "Good evening" }
    val day = remember { SimpleDateFormat("EEE", Locale.getDefault()).format(now.time) }
    val date = remember { SimpleDateFormat("MMMM d", Locale.getDefault()).format(now.time) }
    val year = now.get(Calendar.YEAR)

    Column(Modifier.fillMaxSize().padding(horizontal = Space.md, vertical = Space.lg)) {
        HairlineCard(Modifier.fillMaxWidth(), padding = Space.lg) {
            Row(verticalAlignment = Alignment.Top) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                    Text(day, style = MaterialTheme.typography.displayMedium)
                    Spacer(Modifier.width(6.dp))
                    Box(Modifier.size(8.dp).clip(CircleShape).background(Assissbot.state.stop))
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(date, style = MaterialTheme.typography.bodyMedium, color = Assissbot.state.textMuted)
                    Text("$year", style = MaterialTheme.typography.bodyMedium, color = Assissbot.state.textFaint)
                }
            }
            Spacer(Modifier.height(Space.md))
            Text(
                "$greet${if (userName.isNotBlank()) ", $userName" else ""}.",
                style = MaterialTheme.typography.headlineSmall
            )
            Text(
                "Tap the flame and say what you need. I'll do it, check it worked, and tell you.",
                style = MaterialTheme.typography.headlineSmall,
                color = Assissbot.state.textFaint
            )
        }

        Spacer(Modifier.height(Space.xl))
        SectionLabel("Try saying")
        val suggestions = listOf(
            "Set an alarm for 6:30 tomorrow" to "Clock",
            "What's on my screen right now?" to "Screen",
            "Read my latest messages" to "Messages",
            "Remind me to submit my assignment at 5 pm" to "Calendar"
        )
        suggestions.chunked(2).forEach { rowItems ->
            Row(horizontalArrangement = Arrangement.spacedBy(Space.sm), modifier = Modifier.padding(bottom = Space.sm)) {
                rowItems.forEach { (text, tag) ->
                    HairlineCard(Modifier.weight(1f).heightIn(min = 96.dp), onClick = { onSuggestion(text) }) {
                        Text(tag.uppercase(), style = MaterialTheme.typography.labelSmall, color = Assissbot.state.textFaint)
                        Spacer(Modifier.height(Space.xs))
                        Text(text, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
    }
}

// ── Messages ────────────────────────────────────────────────────────────────

@Composable
private fun MessageRow(msg: Message) {
    when (msg.role) {
        MessageRole.USER -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            Box(
                Modifier
                    .widthIn(max = 300.dp)
                    .clip(RoundedCornerShape(18.dp, 18.dp, 4.dp, 18.dp))
                    .background(MaterialTheme.colorScheme.surfaceContainerHigh)
                    .border(1.dp, Assissbot.state.hairline, RoundedCornerShape(18.dp, 18.dp, 4.dp, 18.dp))
                    .padding(horizontal = 14.dp, vertical = 10.dp)
            ) { Text(msg.content, style = MaterialTheme.typography.bodyLarge) }
        }
        MessageRole.ASSISTANT -> Row(Modifier.fillMaxWidth().padding(end = Space.xl), verticalAlignment = Alignment.Top) {
            Box(
                Modifier.padding(top = 3.dp).size(22.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
                contentAlignment = Alignment.Center
            ) { AssissbotMark(11.dp, tint = MaterialTheme.colorScheme.onPrimary) }
            Spacer(Modifier.width(Space.sm))
            Text(msg.content, style = MaterialTheme.typography.bodyLarge)
        }
        MessageRole.TOOL -> {
            val text = StepLabels.forTranscript(msg.toolName, msg.content)
            val color = when {
                msg.content.contains("⏸") -> Assissbot.state.awaiting
                msg.content.contains("⛔") || msg.content.contains("FAILED", true) ||
                    msg.content.contains("not found", true) || msg.content.contains("Could not", true) -> Assissbot.state.failed
                else -> Assissbot.state.verified
            }
            Row(Modifier.fillMaxWidth().padding(start = 34.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(6.dp).clip(CircleShape).background(color))
                Spacer(Modifier.width(Space.xs))
                Text(
                    text, style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint,
                    maxLines = 2, overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

// ── Authorization gate UI ───────────────────────────────────────────────────

@Composable
private fun ConfirmationCard(pending: PendingAuthorization, onConfirm: () -> Unit, onDeny: () -> Unit) {
    val headline = pending.summary.substringBefore("\nDetails:")
    val details = pending.summary.substringAfter("\nDetails: ", "")
    HairlineCard(
        Modifier.fillMaxWidth().padding(horizontal = Space.md, vertical = Space.xs)
            .semantics { liveRegion = LiveRegionMode.Assertive },
        padding = Space.lg
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(8.dp).clip(CircleShape).background(Assissbot.state.awaiting))
            Spacer(Modifier.width(Space.xs))
            Text("Needs your confirmation", style = MaterialTheme.typography.labelMedium, color = Assissbot.state.awaiting)
        }
        Spacer(Modifier.height(Space.sm))
        Text(headline, style = MaterialTheme.typography.titleMedium)
        if (details.isNotBlank()) {
            Spacer(Modifier.height(Space.xs))
            Text(details, style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint)
        }
        Spacer(Modifier.height(Space.xs))
        Text(
            "Nothing has been done yet. This only runs if you confirm, and only exactly as shown.",
            style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textMuted
        )
        Spacer(Modifier.height(Space.md))
        Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
            AssissbotButton("Don't do it", onClick = onDeny, kind = ButtonKind.SECONDARY, modifier = Modifier.weight(1f))
            AssissbotButton("Confirm", onClick = onConfirm, modifier = Modifier.weight(1f))
        }
    }
}

@Suppress("unused")
private val Transparent = Color.Transparent
