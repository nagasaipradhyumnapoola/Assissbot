package com.assissbot.app.presentation.onboarding

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.assissbot.app.data.remote.LlmProviderType
import com.assissbot.app.data.repository.SettingsRepository
import com.assissbot.app.presentation.voice.VoiceInputManager
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class OnboardingViewModel @Inject constructor(
    private val settingsRepository: SettingsRepository,
    private val voice: VoiceInputManager
) : ViewModel() {

    enum class Step { WELCOME, MODE, LANGUAGE, NAME, PROVIDER, PERMISSIONS }

    var step by mutableStateOf(Step.WELCOME)
        private set

    var appMode by mutableStateOf("normal")
    var language by mutableStateOf("auto")
    var userName by mutableStateOf("")
    var provider by mutableStateOf(LlmProviderType.FREELLM.id)
    var freeLlmUrl by mutableStateOf("")
    var freeLlmKey by mutableStateOf("")
    var sarvamKey by mutableStateOf("")

    /** Whether build-time / stored defaults already make a provider usable. */
    var hasFreeLlmDefaults by mutableStateOf(false); private set
    var hasSarvamDefaults by mutableStateOf(false); private set

    val accessible: Boolean get() = appMode == "accessibility"

    init {
        viewModelScope.launch {
            hasFreeLlmDefaults = settingsRepository.freeLlmBaseUrl.first().isNotBlank() &&
                settingsRepository.freeLlmApiKey.first().isNotBlank()
            hasSarvamDefaults = settingsRepository.sarvamApiKey.first().isNotBlank()
        }
    }

    val stepIndex: Int get() = step.ordinal
    val stepCount: Int get() = Step.entries.size

    fun next() {
        step = Step.entries.getOrElse(step.ordinal + 1) { step }
        narrate()
    }

    fun back() {
        if (step.ordinal > 0) step = Step.entries[step.ordinal - 1]
        narrate()
    }

    /** "I use a screen reader" from the welcome screen: switch to accessibility and continue. */
    fun chooseAccessibleStart() {
        appMode = "accessibility"
        step = Step.MODE
        narrate()
    }

    fun chooseMode(mode: String) {
        appMode = mode
        if (mode == "accessibility") voice.speakAlways("Accessibility mode selected. I'll describe every step out loud.")
    }

    /** Spoken, nonvisual onboarding (Accessibility Mode). */
    private fun narrate() {
        if (!accessible) return
        voice.speakAlways(
            when (step) {
                Step.WELCOME -> "Welcome to Assissbot."
                Step.MODE -> "Choose how you'll use Assissbot. Accessibility mode is selected. The continue button is at the bottom of the screen."
                Step.LANGUAGE -> "Choose your language. Auto detects what you speak. Then continue."
                Step.NAME -> "What should I call you? You can type a name, or skip."
                Step.PROVIDER -> "Choose the AI service. If one is already set up, just continue."
                Step.PERMISSIONS -> "Last step. Allow the microphone, then turn on screen control so I can read and operate apps for you. I'll wait."
            }
        )
    }

    fun complete(onDone: () -> Unit) = viewModelScope.launch {
        settingsRepository.setAppMode(appMode)
        settingsRepository.setVoiceLanguage(language)
        if (appMode == "accessibility") {
            settingsRepository.setSpeakReplies(true)
            settingsRepository.setNarrationLevel("balanced")
        }
        settingsRepository.setUserName(userName.trim())
        settingsRepository.setSelectedProvider(provider)
        if (freeLlmUrl.isNotBlank()) settingsRepository.setFreeLlmBaseUrl(freeLlmUrl.trim())
        if (freeLlmKey.isNotBlank()) settingsRepository.setFreeLlmApiKey(freeLlmKey)
        if (sarvamKey.isNotBlank()) settingsRepository.setSarvamApiKey(sarvamKey)
        settingsRepository.setAgentName("Assissbot")
        settingsRepository.setOnboardingDone(true)
        if (appMode == "accessibility") voice.speakAlways("You're all set. Tap the flame at the bottom right, or use the Quick Settings tile, and tell me what you need.")
        onDone()
    }
}
