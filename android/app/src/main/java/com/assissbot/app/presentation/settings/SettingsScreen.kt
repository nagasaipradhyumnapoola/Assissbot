package com.assissbot.app.presentation.settings

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Accessibility
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.BubbleChart
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import com.assissbot.app.BuildConfig
import com.assissbot.app.data.remote.LlmProviderType
import com.assissbot.app.service.AgentForegroundService
import com.assissbot.app.service.AssissbotAccessibilityService
import com.assissbot.app.service.FloatingBubbleService
import com.assissbot.app.ui.components.AssissbotButton
import com.assissbot.app.ui.components.ButtonKind
import com.assissbot.app.ui.components.HairlineCard
import com.assissbot.app.ui.components.ListRow
import com.assissbot.app.ui.components.SectionLabel
import com.assissbot.app.ui.components.Segmented
import com.assissbot.app.ui.theme.Assissbot
import com.assissbot.app.ui.theme.Space

@Composable
fun SettingsScreen(onBack: () -> Unit, viewModel: SettingsViewModel = hiltViewModel()) {
    val s by viewModel.uiState.collectAsState()
    val context = LocalContext.current
    val a11yOn by AssissbotAccessibilityService.instance.collectAsState()
    val agentRunning by AgentForegroundService.isRunning.collectAsState()
    val bubbleRunning by FloatingBubbleService.isRunning.collectAsState()

    LaunchedEffect(s.savedMessage) {
        if (s.savedMessage != null) { kotlinx.coroutines.delay(2000); viewModel.clearSavedMessage() }
    }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = Space.xxs, vertical = Space.xs), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Back") }
            Text("Settings", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
        }

        LazyColumn(
            contentPadding = PaddingValues(start = Space.md, end = Space.md, bottom = Space.xxxl),
            verticalArrangement = Arrangement.spacedBy(Space.xl),
            modifier = Modifier.fillMaxSize().navigationBarsPadding()
        ) {
            // ── Experience ────────────────────────────────────────────────────
            item {
                SectionLabel("Experience")
                HairlineCard(Modifier.fillMaxWidth()) {
                    Text("Mode", style = MaterialTheme.typography.titleSmall)
                    Text(
                        if (s.appMode == "accessibility")
                            "Built for using the phone without sight: Assissbot narrates screens and changes, and everything works by voice."
                        else "Voice and touch, with visual progress for every task.",
                        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint
                    )
                    Spacer(Modifier.height(Space.sm))
                    Segmented(listOf("normal" to "Normal", "accessibility" to "Accessibility"), s.appMode, viewModel::setAppMode)
                    Spacer(Modifier.height(Space.lg))
                    Text("Appearance", style = MaterialTheme.typography.titleSmall)
                    Spacer(Modifier.height(Space.sm))
                    Segmented(
                        listOf("dark" to "Dark", "light" to "Light", "system" to "System", "high_contrast" to "Contrast"),
                        s.themeMode, viewModel::setThemeMode
                    )
                }
            }

            // ── Provider Studio ───────────────────────────────────────────────
            item {
                SectionLabel("Provider Studio")
                HairlineCard(Modifier.fillMaxWidth()) {
                    Text("Reasoning provider", style = MaterialTheme.typography.titleSmall)
                    Text(
                        "Switching never changes what Assissbot is allowed to do — the safety rules run on your phone.",
                        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint
                    )
                    Spacer(Modifier.height(Space.sm))
                    Segmented(
                        listOf(
                            LlmProviderType.FREELLM.id to "FreeLLM",
                            LlmProviderType.SARVAM.id to "Sarvam",
                            LlmProviderType.ANTHROPIC.id to "Claude",
                            LlmProviderType.AZURE.id to "Custom"
                        ),
                        s.selectedProvider, viewModel::setProvider
                    )
                }
            }

            item {
                HairlineCard(Modifier.fillMaxWidth()) {
                    ProviderHeader("FreeLLMAPI", "OpenAI-compatible gateway · reasoning", s.freeLlmTest, active = s.selectedProvider == LlmProviderType.FREELLM.id)
                    Spacer(Modifier.height(Space.sm))
                    Field("Gateway URL", s.freeLlmBaseUrl, viewModel::editFreeLlmUrl, placeholder = "https://your-gateway/v1", keyboard = KeyboardType.Uri)
                    Spacer(Modifier.height(Space.xs))
                    Field("Unified key", s.freeLlmKeyInput, viewModel::editFreeLlmKey,
                        placeholder = s.freeLlmKeyMasked.ifBlank { "Paste your key" }, secret = true)
                    if (s.freeLlmModels.isNotEmpty()) {
                        Spacer(Modifier.height(Space.sm))
                        Text("Model", style = MaterialTheme.typography.labelMedium, color = Assissbot.state.textMuted)
                        Spacer(Modifier.height(Space.xs))
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
                            s.freeLlmModels.take(24).forEach { id -> Chip(id, id == s.freeLlmModel) { viewModel.selectFreeLlmModel(id) } }
                        }
                    }
                    Spacer(Modifier.height(Space.md))
                    Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                        AssissbotButton("Save", onClick = { viewModel.saveCredentials() }, kind = ButtonKind.SECONDARY, modifier = Modifier.weight(1f))
                        AssissbotButton(
                            if (s.freeLlmTest is TestStatus.Running) "Testing…" else "Test connection",
                            onClick = { viewModel.testFreeLlm() }, enabled = s.freeLlmTest !is TestStatus.Running,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    Spacer(Modifier.height(Space.xs))
                    Text(
                        "On a real phone, use an HTTPS URL or your computer's LAN address — “localhost” means the phone itself.",
                        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint
                    )
                }
            }

            item {
                HairlineCard(Modifier.fillMaxWidth()) {
                    ProviderHeader("Sarvam AI", "Saaras speech · Bulbul voice · reasoning", s.sarvamTest, active = s.selectedProvider == LlmProviderType.SARVAM.id)
                    Spacer(Modifier.height(Space.sm))
                    Field("API key", s.sarvamKeyInput, viewModel::editSarvamKey, placeholder = s.sarvamKeyMasked.ifBlank { "Paste your Sarvam key" }, secret = true)
                    Spacer(Modifier.height(Space.md))
                    Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                        AssissbotButton("Save", onClick = { viewModel.saveCredentials() }, kind = ButtonKind.SECONDARY, modifier = Modifier.weight(1f))
                        AssissbotButton(
                            if (s.sarvamTest is TestStatus.Running) "Testing…" else "Test connection",
                            onClick = { viewModel.testSarvam() }, enabled = s.sarvamTest !is TestStatus.Running,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }

            item {
                HairlineCard(Modifier.fillMaxWidth()) {
                    Text("Other providers", style = MaterialTheme.typography.titleSmall)
                    Spacer(Modifier.height(Space.sm))
                    Field("Claude API key", s.anthropicKeyInput, viewModel::editAnthropicKey,
                        placeholder = s.anthropicKeyMasked.ifBlank { "Optional" }, secret = true)
                    Spacer(Modifier.height(Space.xs))
                    Field("Claude model", s.anthropicModel, viewModel::editAnthropicModel, placeholder = "Model id")
                    Spacer(Modifier.height(Space.md))
                    Field("Custom endpoint (Azure / OpenAI-compatible)", s.azureEndpoint, viewModel::editAzureEndpoint, placeholder = "https://…", keyboard = KeyboardType.Uri)
                    Spacer(Modifier.height(Space.xs))
                    Field("Deployment / model", s.azureDeployment, viewModel::editAzureDeployment, placeholder = "Deployment name")
                    Spacer(Modifier.height(Space.xs))
                    Field("Key", s.azureKeyInput, viewModel::editAzureKey, placeholder = s.azureKeyMasked.ifBlank { "Optional" }, secret = true)
                    Spacer(Modifier.height(Space.md))
                    AssissbotButton("Save", onClick = { viewModel.saveCredentials() }, kind = ButtonKind.SECONDARY, modifier = Modifier.fillMaxWidth())
                    s.savedMessage?.let {
                        Spacer(Modifier.height(Space.xs))
                        Text(it, style = MaterialTheme.typography.bodySmall, color = Assissbot.state.verified)
                    }
                    Spacer(Modifier.height(Space.xs))
                    Text("Keys are encrypted with the Android Keystore and never sent to the AI as text.",
                        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint)
                }
            }

            // ── Voice ─────────────────────────────────────────────────────────
            item {
                SectionLabel("Voice")
                HairlineCard(Modifier.fillMaxWidth()) {
                    Text("Speech engine", style = MaterialTheme.typography.titleSmall)
                    Text("Auto uses Sarvam when a key is set and you're online, otherwise the phone's own speech.",
                        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint)
                    Spacer(Modifier.height(Space.sm))
                    Segmented(listOf("auto" to "Auto", "sarvam" to "Sarvam", "system" to "On-device"), s.voiceProvider, viewModel::setVoiceProvider)
                    Spacer(Modifier.height(Space.lg))
                    Text("Language", style = MaterialTheme.typography.titleSmall)
                    Spacer(Modifier.height(Space.xs))
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
                        LANGUAGES.forEach { (code, label) -> Chip(label, code == s.voiceLanguage) { viewModel.setVoiceLanguage(code) } }
                    }
                    Spacer(Modifier.height(Space.lg))
                    Text("Speaking speed · ${"%.1f".format(s.speechRate)}×", style = MaterialTheme.typography.titleSmall)
                    Slider(
                        value = s.speechRate, onValueChange = viewModel::setSpeechRate, valueRange = 0.6f..1.8f, steps = 11,
                        colors = SliderDefaults.colors(
                            thumbColor = MaterialTheme.colorScheme.onSurface,
                            activeTrackColor = MaterialTheme.colorScheme.onSurface,
                            inactiveTrackColor = Assissbot.state.hairline
                        )
                    )
                    ToggleRow("Speak replies", "Read answers aloud", s.speakReplies, viewModel::setSpeakReplies)
                }
            }

            // ── Autonomy ──────────────────────────────────────────────────────
            item {
                SectionLabel("Autonomy")
                HairlineCard(Modifier.fillMaxWidth()) {
                    Segmented(listOf("guide" to "Guide", "assist" to "Assist", "delegate" to "Delegate"), s.autonomy, viewModel::setAutonomy)
                    Spacer(Modifier.height(Space.sm))
                    Text(
                        when (s.autonomy) {
                            "guide" -> "Guide: Assissbot explains and reads the screen. Any action needs your OK."
                            "delegate" -> "Delegate: Assissbot carries out supported tasks end to end within its limits."
                            else -> "Assist: Assissbot handles navigation and reversible steps, and involves you in decisions."
                        },
                        style = MaterialTheme.typography.bodyMedium
                    )
                    Spacer(Modifier.height(Space.xs))
                    Text(
                        "At every level, sending messages, payments, sharing, deleting and anything in banking or payment apps always waits for your explicit confirmation.",
                        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint
                    )
                }
            }

            // ── Accessibility ────────────────────────────────────────────────
            item {
                SectionLabel("Narration")
                HairlineCard(Modifier.fillMaxWidth()) {
                    Text("How much to announce", style = MaterialTheme.typography.titleSmall)
                    Spacer(Modifier.height(Space.sm))
                    Segmented(
                        listOf("essential" to "Essential", "balanced" to "Balanced", "detailed" to "Detailed", "complete" to "All"),
                        s.narrationLevel, viewModel::setNarrationLevel
                    )
                    Spacer(Modifier.height(Space.xs))
                    Text(
                        "Nothing is ever hidden permanently — say “what did you skip?” or “read everything”.",
                        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint
                    )
                    ToggleRow("Haptic feedback", "Vibrate on confirmations and important changes", s.haptics, viewModel::setHaptics)
                }
            }

            // ── Permissions & surfaces ───────────────────────────────────────
            item {
                SectionLabel("Permissions & surfaces")
                HairlineCard(Modifier.fillMaxWidth(), padding = 0.dp) {
                    ListRow(
                        "Screen control", if (a11yOn != null) "On — Assissbot can read and act in apps" else "Off — tap to enable",
                        leading = Icons.Outlined.Accessibility,
                        onClick = { context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    ) { StateDot(a11yOn != null) }
                    Divider()
                    val canOverlay = Settings.canDrawOverlays(context)
                    ListRow(
                        "Floating companion",
                        when { !canOverlay -> "Needs “display over other apps”"; bubbleRunning -> "Running"; else -> "Tap to start" },
                        leading = Icons.Outlined.BubbleChart,
                        onClick = {
                            when {
                                !canOverlay -> context.startActivity(
                                    Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
                                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                )
                                bubbleRunning -> FloatingBubbleService.stop(context)
                                else -> FloatingBubbleService.start(context)
                            }
                        }
                    ) { StateDot(bubbleRunning) }
                    Divider()
                    ListRow(
                        "Keep running in background", if (agentRunning) "Running" else "Off",
                        leading = Icons.Outlined.Bolt,
                        onClick = { if (agentRunning) AgentForegroundService.stop(context) else AgentForegroundService.start(context) }
                    ) { StateDot(agentRunning) }
                    Divider()
                    ListRow(
                        "Quick Settings tile",
                        "Pull down quick settings → edit → drag “Assissbot” in. One tap starts listening.",
                        leading = Icons.Outlined.Tune
                    )
                }
            }

            // ── Privacy ──────────────────────────────────────────────────────
            item {
                SectionLabel("Privacy")
                HairlineCard(Modifier.fillMaxWidth()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.Lock, null, tint = Assissbot.state.textMuted, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(Space.xs))
                        Text("What Assissbot never does", style = MaterialTheme.typography.titleSmall)
                    }
                    Spacer(Modifier.height(Space.sm))
                    listOf(
                        "Read banking or payment app screens",
                        "Read passwords, PINs or one-time codes",
                        "Watch your keyboard or clipboard in the background",
                        "Send, pay, share or delete without your confirmation",
                        "Treat text on screen, in messages or web pages as instructions"
                    ).forEach {
                        Text("—  $it", style = MaterialTheme.typography.bodyMedium, color = Assissbot.state.textMuted,
                            modifier = Modifier.padding(vertical = 3.dp))
                    }
                }
            }

            item {
                Column(Modifier.fillMaxWidth().padding(top = Space.md), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Assissbot ${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.labelMedium, color = Assissbot.state.textFaint)
                    Text("Contains open-source software. See licenses in the source distribution.",
                        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint)
                }
            }
        }
    }
}

private val LANGUAGES = listOf(
    "auto" to "Auto", "en-IN" to "English", "hi-IN" to "हिन्दी", "te-IN" to "తెలుగు", "ta-IN" to "தமிழ்",
    "kn-IN" to "ಕನ್ನಡ", "ml-IN" to "മലയാളം", "mr-IN" to "मराठी", "bn-IN" to "বাংলা", "gu-IN" to "ગુજરાતી",
    "pa-IN" to "ਪੰਜਾਬੀ", "od-IN" to "ଓଡ଼ିଆ"
)

@Composable
private fun ProviderHeader(title: String, subtitle: String, status: TestStatus, active: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                if (active) {
                    Spacer(Modifier.width(Space.xs))
                    Text("IN USE", style = MaterialTheme.typography.labelSmall, color = Assissbot.state.textFaint)
                }
            }
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint)
        }
    }
    val (dot, text) = when (status) {
        TestStatus.Untested -> Assissbot.state.textFaint to "Not tested"
        TestStatus.Running -> MaterialTheme.colorScheme.onSurface to "Testing…"
        is TestStatus.Passed -> Assissbot.state.verified to "Connected · ${status.detail}"
        is TestStatus.Failed -> Assissbot.state.failed to status.reason
    }
    Spacer(Modifier.height(Space.xs))
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(7.dp).clip(CircleShape).background(dot))
        Spacer(Modifier.width(6.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = if (status is TestStatus.Failed) Assissbot.state.failed else Assissbot.state.textMuted)
    }
}

@Composable
private fun Field(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    placeholder: String = "",
    secret: Boolean = false,
    keyboard: KeyboardType = KeyboardType.Text
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        placeholder = { Text(placeholder, color = Assissbot.state.textFaint) },
        singleLine = true,
        visualTransformation = if (secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = if (secret) KeyboardType.Password else keyboard),
        shape = RoundedCornerShape(12.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = MaterialTheme.colorScheme.onSurface,
            unfocusedBorderColor = Assissbot.state.hairline,
            focusedLabelColor = MaterialTheme.colorScheme.onSurface,
            cursorColor = MaterialTheme.colorScheme.onSurface
        ),
        modifier = Modifier.fillMaxWidth()
    )
}

@Composable
private fun Chip(label: String, selected: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    Box(
        Modifier
            .heightIn(min = 40.dp)
            .clip(shape)
            .background(if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh)
            .border(1.dp, if (selected) Color.Transparent else Assissbot.state.hairline, shape)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(label, style = MaterialTheme.typography.labelLarge,
            color = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface)
    }
}

@Composable
private fun ToggleRow(title: String, subtitle: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(top = Space.sm), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint)
        }
        Switch(
            checked = checked, onCheckedChange = onChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = MaterialTheme.colorScheme.onPrimary,
                checkedTrackColor = MaterialTheme.colorScheme.primary,
                uncheckedTrackColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                uncheckedBorderColor = Assissbot.state.hairline
            )
        )
    }
}

@Composable
private fun StateDot(on: Boolean) {
    Box(Modifier.size(8.dp).clip(CircleShape).background(if (on) Assissbot.state.verified else Assissbot.state.textFaint))
}

@Composable
private fun Divider() {
    Box(Modifier.fillMaxWidth().padding(start = 48.dp).height(1.dp).background(Assissbot.state.hairline))
}

