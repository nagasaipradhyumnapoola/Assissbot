package com.assissbot.app.presentation.onboarding

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.assissbot.app.data.remote.LlmProviderType
import com.assissbot.app.service.AssissbotAccessibilityService
import com.assissbot.app.ui.components.AssissbotButton
import com.assissbot.app.ui.components.AssissbotMark
import com.assissbot.app.ui.components.ButtonKind
import com.assissbot.app.ui.components.HairlineCard
import com.assissbot.app.ui.theme.Assissbot
import com.assissbot.app.ui.theme.Motion
import com.assissbot.app.ui.theme.Space

@Composable
fun OnboardingScreen(onComplete: () -> Unit, vm: OnboardingViewModel = hiltViewModel()) {
    val reduced = Assissbot.reducedMotion
    Column(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
            .statusBarsPadding().navigationBarsPadding().imePadding()
    ) {
        // Progress — thin segmented bar (real position, not a fake percentage).
        if (vm.step != OnboardingViewModel.Step.WELCOME) {
            Row(Modifier.fillMaxWidth().padding(horizontal = Space.md, vertical = Space.sm), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                repeat(vm.stepCount - 1) { i ->
                    Box(
                        Modifier.weight(1f).height(3.dp).clip(CircleShape)
                            .background(if (i < vm.stepIndex) MaterialTheme.colorScheme.onBackground else Assissbot.state.hairline)
                    )
                }
            }
        }
        AnimatedContent(
            targetState = vm.step,
            transitionSpec = {
                val forward = targetState.ordinal > initialState.ordinal
                (fadeIn(tween(Motion.ENTER_MS, easing = Motion.EaseOut)) +
                    (if (reduced) fadeIn(tween(0)) else slideInHorizontally(tween(Motion.ENTER_MS, easing = Motion.EaseOut)) { w -> if (forward) w / 8 else -w / 8 }))
                    .togetherWith(fadeOut(tween(Motion.EXIT_MS)))
            },
            label = "onboarding",
            modifier = Modifier.weight(1f)
        ) { step ->
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Space.lg)) {
                when (step) {
                    OnboardingViewModel.Step.WELCOME -> Welcome(vm)
                    OnboardingViewModel.Step.MODE -> ModeStep(vm)
                    OnboardingViewModel.Step.LANGUAGE -> LanguageStep(vm)
                    OnboardingViewModel.Step.NAME -> NameStep(vm)
                    OnboardingViewModel.Step.PROVIDER -> ProviderStep(vm)
                    OnboardingViewModel.Step.PERMISSIONS -> PermissionsStep()
                }
            }
        }
        if (vm.step != OnboardingViewModel.Step.WELCOME) {
            Row(Modifier.fillMaxWidth().padding(Space.md), horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                AssissbotButton("Back", onClick = vm::back, kind = ButtonKind.GHOST, modifier = Modifier.weight(1f))
                if (vm.step == OnboardingViewModel.Step.PERMISSIONS) {
                    AssissbotButton("Start using Assissbot", onClick = { vm.complete(onComplete) }, modifier = Modifier.weight(2f))
                } else {
                    AssissbotButton("Continue", onClick = vm::next, modifier = Modifier.weight(2f))
                }
            }
        }
    }
}

@Composable
private fun Welcome(vm: OnboardingViewModel) {
    Column(Modifier.fillMaxWidth().heightIn(min = 640.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Spacer(Modifier.height(96.dp))
        Box(Modifier.size(96.dp).clip(RoundedCornerShape(28.dp)).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
            AssissbotMark(48.dp, tint = MaterialTheme.colorScheme.onPrimary)
        }
        Spacer(Modifier.height(Space.xl))
        Text("Assissbot", style = MaterialTheme.typography.titleLarge, color = Assissbot.state.textMuted)
        Spacer(Modifier.height(Space.md))
        Text(
            "Say it.\nIt's done.",
            style = MaterialTheme.typography.displayLarge, textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() }
        )
        Spacer(Modifier.height(Space.md))
        Text(
            "An assistant that operates your phone for you — and checks that it actually worked.",
            style = MaterialTheme.typography.bodyLarge, color = Assissbot.state.textMuted, textAlign = TextAlign.Center
        )
        Spacer(Modifier.weight(1f))
        Spacer(Modifier.height(Space.xxl))
        AssissbotButton("Get started", onClick = vm::next, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(Space.sm))
        AssissbotButton("I use a screen reader", onClick = vm::chooseAccessibleStart, kind = ButtonKind.SECONDARY, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(Space.lg))
    }
}

@Composable
private fun StepTitle(title: String, subtitle: String) {
    Spacer(Modifier.height(Space.xl))
    Text(title, style = MaterialTheme.typography.headlineLarge, modifier = Modifier.semantics { heading() })
    Spacer(Modifier.height(Space.xs))
    Text(subtitle, style = MaterialTheme.typography.bodyLarge, color = Assissbot.state.textMuted)
    Spacer(Modifier.height(Space.xl))
}

@Composable
private fun ChoiceCard(title: String, body: String, selected: Boolean, onClick: () -> Unit) {
    val shape = MaterialTheme.shapes.large
    Column(
        Modifier.fillMaxWidth().padding(bottom = Space.sm).clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .border(if (selected) 2.dp else 1.dp, if (selected) MaterialTheme.colorScheme.onSurface else Assissbot.state.hairline, shape)
            .semantics { this.selected = selected; role = Role.RadioButton }
            .clickable(onClick = onClick)
            .padding(Space.lg)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
            Box(
                Modifier.size(20.dp).clip(CircleShape)
                    .border(2.dp, if (selected) MaterialTheme.colorScheme.onSurface else Assissbot.state.hairline, CircleShape)
                    .padding(4.dp).clip(CircleShape)
                    .background(if (selected) MaterialTheme.colorScheme.onSurface else Color.Transparent)
            )
        }
        Spacer(Modifier.height(Space.xs))
        Text(body, style = MaterialTheme.typography.bodyMedium, color = Assissbot.state.textMuted)
    }
}

@Composable
private fun ModeStep(vm: OnboardingViewModel) {
    StepTitle("How will you use it?", "You can switch any time in Settings. Your tasks and history carry over.")
    ChoiceCard("Normal", "Talk or type. See each step as Assissbot works, with visual confirmations.", vm.appMode == "normal") { vm.chooseMode("normal") }
    ChoiceCard(
        "Accessibility",
        "Designed for blind and low-vision use. Assissbot reads screens, announces what changed, and every step works by voice.",
        vm.appMode == "accessibility"
    ) { vm.chooseMode("accessibility") }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LanguageStep(vm: OnboardingViewModel) {
    StepTitle("Your language", "Speak naturally — mixing languages like Hinglish is fine.")
    val langs = listOf(
        "auto" to "Auto-detect", "en-IN" to "English", "hi-IN" to "हिन्दी", "te-IN" to "తెలుగు", "ta-IN" to "தமிழ்",
        "kn-IN" to "ಕನ್ನಡ", "ml-IN" to "മലയാളം", "mr-IN" to "मराठी", "bn-IN" to "বাংলা", "gu-IN" to "ગુજરાતી",
        "pa-IN" to "ਪੰਜਾਬੀ", "od-IN" to "ଓଡ଼ିଆ"
    )
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.xs), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
        langs.forEach { (code, label) ->
            val sel = vm.language == code
            val shape = RoundedCornerShape(12.dp)
            Box(
                Modifier.heightIn(min = 48.dp).clip(shape)
                    .background(if (sel) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainer)
                    .border(1.dp, if (sel) Color.Transparent else Assissbot.state.hairline, shape)
                    .semantics { selected = sel; role = Role.RadioButton }
                    .clickable { vm.language = code }
                    .padding(horizontal = Space.md),
                contentAlignment = Alignment.Center
            ) {
                Text(label, style = MaterialTheme.typography.titleSmall,
                    color = if (sel) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}

@Composable
private fun NameStep(vm: OnboardingViewModel) {
    StepTitle("What should I call you?", "Optional. Used only on this phone to greet you.")
    OutlinedTextField(
        value = vm.userName, onValueChange = { vm.userName = it }, singleLine = true,
        label = { Text("Your name") }, shape = RoundedCornerShape(14.dp),
        colors = fieldColors(), modifier = Modifier.fillMaxWidth()
    )
}

@Composable
private fun ProviderStep(vm: OnboardingViewModel) {
    StepTitle("Choose the AI service", "Assissbot's safety rules run on your phone, whichever service you pick.")
    ChoiceCard(
        "FreeLLMAPI",
        if (vm.hasFreeLlmDefaults) "Ready — a gateway is already configured." else "Your OpenAI-compatible gateway (URL + unified key).",
        vm.provider == LlmProviderType.FREELLM.id
    ) { vm.provider = LlmProviderType.FREELLM.id }
    ChoiceCard(
        "Sarvam AI",
        if (vm.hasSarvamDefaults) "Ready — a Sarvam key is configured. Indian-language voice included." else "One Sarvam key covers voice and reasoning in Indian languages.",
        vm.provider == LlmProviderType.SARVAM.id
    ) { vm.provider = LlmProviderType.SARVAM.id }

    if (vm.provider == LlmProviderType.FREELLM.id && !vm.hasFreeLlmDefaults) {
        Spacer(Modifier.height(Space.sm))
        OutlinedTextField(vm.freeLlmUrl, { vm.freeLlmUrl = it }, label = { Text("Gateway URL") }, singleLine = true,
            shape = RoundedCornerShape(14.dp), colors = fieldColors(), modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(Space.xs))
        OutlinedTextField(vm.freeLlmKey, { vm.freeLlmKey = it }, label = { Text("Unified key") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(), shape = RoundedCornerShape(14.dp), colors = fieldColors(), modifier = Modifier.fillMaxWidth())
    }
    if (!vm.hasSarvamDefaults) {
        Spacer(Modifier.height(Space.sm))
        OutlinedTextField(vm.sarvamKey, { vm.sarvamKey = it }, label = { Text("Sarvam key (optional, for voice)") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(), shape = RoundedCornerShape(14.dp), colors = fieldColors(), modifier = Modifier.fillMaxWidth())
    }
    Spacer(Modifier.height(Space.sm))
    Text("You can test connections and change models later in Provider Studio.",
        style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint)
}

@Composable
private fun PermissionsStep() {
    val context = LocalContext.current
    var refresh by remember { mutableIntStateOf(0) }
    // Re-check when returning from system settings.
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val obs = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) refresh++ }
        owner.lifecycle.addObserver(obs)
        onDispose { owner.lifecycle.removeObserver(obs) }
    }
    val a11y by AssissbotAccessibilityService.instance.collectAsState()
    val micGranted = remember(refresh) {
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    }
    val notifGranted = remember(refresh) {
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    }
    val micLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { refresh++ }
    val notifLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { refresh++ }

    StepTitle("Allow access", "Each permission has one job. Nothing runs without you knowing.")
    PermissionCard("Microphone", "So you can talk to Assissbot.", micGranted) {
        micLauncher.launch(Manifest.permission.RECORD_AUDIO)
    }
    PermissionCard(
        "Screen control",
        "Lets Assissbot read screens and tap for you. Banking and payment apps are never read. Find “Assissbot Agent” and turn it on.",
        a11y != null
    ) { context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    if (Build.VERSION.SDK_INT >= 33) {
        PermissionCard("Notifications", "Shows when Assissbot is working in the background.", notifGranted) {
            notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }
}

@Composable
private fun PermissionCard(title: String, body: String, granted: Boolean, onGrant: () -> Unit) {
    HairlineCard(Modifier.fillMaxWidth().padding(bottom = Space.sm)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(2.dp))
                Text(body, style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textMuted)
            }
            Spacer(Modifier.width(Space.sm))
            if (granted) {
                Text("Allowed", style = MaterialTheme.typography.labelLarge, color = Assissbot.state.verified)
            } else {
                AssissbotButton("Allow", onClick = onGrant, kind = ButtonKind.SECONDARY)
            }
        }
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = MaterialTheme.colorScheme.onSurface,
    unfocusedBorderColor = Assissbot.state.hairline,
    focusedLabelColor = MaterialTheme.colorScheme.onSurface,
    cursorColor = MaterialTheme.colorScheme.onSurface
)
