package com.assissbot.app.presentation.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.assissbot.app.data.remote.FreeLlmApiProvider
import com.assissbot.app.data.remote.LlmProviderType
import com.assissbot.app.data.remote.SarvamProvider
import com.assissbot.app.data.remote.SarvamSpeechClient
import com.assissbot.app.data.remote.dto.ApiMessage
import com.assissbot.app.data.repository.SettingsRepository
import com.assissbot.app.data.security.SecretCipher
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import retrofit2.HttpException
import javax.inject.Inject

/** Result of a REAL connection test. Never inferred from a key merely being present. */
sealed class TestStatus {
    data object Untested : TestStatus()
    data object Running : TestStatus()
    data class Passed(val detail: String) : TestStatus()
    data class Failed(val reason: String) : TestStatus()
}

data class SettingsUiState(
    val selectedProvider: String = LlmProviderType.FREELLM.id,
    // FreeLLMAPI
    val freeLlmBaseUrl: String = "",
    val freeLlmKeyMasked: String = "",
    val freeLlmKeyInput: String = "",
    val freeLlmModel: String = "auto",
    val freeLlmModels: List<String> = emptyList(),
    val freeLlmTest: TestStatus = TestStatus.Untested,
    // Sarvam
    val sarvamKeyMasked: String = "",
    val sarvamKeyInput: String = "",
    val sarvamModel: String = "sarvam-105b",
    val sarvamTest: TestStatus = TestStatus.Untested,
    // Anthropic / Azure (custom endpoints)
    val anthropicKeyMasked: String = "",
    val anthropicKeyInput: String = "",
    val anthropicModel: String = "",
    val azureEndpoint: String = "",
    val azureDeployment: String = "",
    val azureKeyMasked: String = "",
    val azureKeyInput: String = "",
    // Voice
    val voiceProvider: String = "auto",
    val voiceLanguage: String = "auto",
    val speechRate: Float = 1.0f,
    val speakReplies: Boolean = true,
    // Behaviour & experience
    val autonomy: String = "assist",
    val appMode: String = "normal",
    val narrationLevel: String = "balanced",
    val haptics: Boolean = true,
    val themeMode: String = "dark",
    val savedMessage: String? = null
)

@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val repo: SettingsRepository,
    private val freeLlm: FreeLlmApiProvider,
    private val sarvam: SarvamProvider,
    private val sarvamSpeech: SarvamSpeechClient
) : ViewModel() {

    private val _ui = MutableStateFlow(SettingsUiState())
    val uiState: StateFlow<SettingsUiState> = _ui.asStateFlow()

    init { reload() }

    private fun reload() = viewModelScope.launch {
        _ui.update {
            it.copy(
                selectedProvider = repo.selectedProvider.first(),
                freeLlmBaseUrl = repo.freeLlmBaseUrl.first(),
                freeLlmKeyMasked = SecretCipher.mask(repo.freeLlmApiKey.first()),
                freeLlmModel = repo.freeLlmModel.first(),
                sarvamKeyMasked = SecretCipher.mask(repo.sarvamApiKey.first()),
                sarvamModel = repo.sarvamModel.first(),
                anthropicKeyMasked = SecretCipher.mask(repo.apiKey.first()),
                anthropicModel = repo.llmModel.first(),
                azureEndpoint = repo.azureEndpoint.first(),
                azureDeployment = repo.azureDeploymentName.first(),
                azureKeyMasked = SecretCipher.mask(repo.azureApiKey.first()),
                voiceProvider = repo.voiceProvider.first(),
                voiceLanguage = repo.voiceLanguage.first(),
                speechRate = repo.speechRate.first(),
                speakReplies = repo.speakReplies.first(),
                autonomy = repo.autonomyLevel.first(),
                appMode = repo.appMode.first(),
                narrationLevel = repo.narrationLevel.first(),
                haptics = repo.haptics.first(),
                themeMode = repo.themeMode.first(),
                freeLlmKeyInput = "", sarvamKeyInput = "", anthropicKeyInput = "", azureKeyInput = ""
            )
        }
    }

    // ── Immediate preferences ────────────────────────────────────────────────
    fun setProvider(id: String) { _ui.update { it.copy(selectedProvider = id) }; viewModelScope.launch { repo.setSelectedProvider(id) } }
    fun setVoiceProvider(v: String) { _ui.update { it.copy(voiceProvider = v) }; viewModelScope.launch { repo.setVoiceProvider(v) } }
    fun setVoiceLanguage(v: String) { _ui.update { it.copy(voiceLanguage = v) }; viewModelScope.launch { repo.setVoiceLanguage(v) } }
    fun setSpeechRate(v: Float) { _ui.update { it.copy(speechRate = v) }; viewModelScope.launch { repo.setSpeechRate(v) } }
    fun setSpeakReplies(v: Boolean) { _ui.update { it.copy(speakReplies = v) }; viewModelScope.launch { repo.setSpeakReplies(v) } }
    fun setAutonomy(v: String) { _ui.update { it.copy(autonomy = v) }; viewModelScope.launch { repo.setAutonomyLevel(v) } }
    fun setAppMode(v: String) { _ui.update { it.copy(appMode = v) }; viewModelScope.launch { repo.setAppMode(v) } }
    fun setNarrationLevel(v: String) { _ui.update { it.copy(narrationLevel = v) }; viewModelScope.launch { repo.setNarrationLevel(v) } }
    fun setHaptics(v: Boolean) { _ui.update { it.copy(haptics = v) }; viewModelScope.launch { repo.setHaptics(v) } }
    fun setThemeMode(v: String) { _ui.update { it.copy(themeMode = v) }; viewModelScope.launch { repo.setThemeMode(v) } }

    // ── Credential editing (in memory until saved) ────────────────────────────
    fun editFreeLlmUrl(v: String) = _ui.update { it.copy(freeLlmBaseUrl = v, freeLlmTest = TestStatus.Untested) }
    fun editFreeLlmKey(v: String) = _ui.update { it.copy(freeLlmKeyInput = v, freeLlmTest = TestStatus.Untested) }
    fun selectFreeLlmModel(v: String) { _ui.update { it.copy(freeLlmModel = v) }; viewModelScope.launch { repo.setFreeLlmModel(v) } }
    fun editSarvamKey(v: String) = _ui.update { it.copy(sarvamKeyInput = v, sarvamTest = TestStatus.Untested) }
    fun editAnthropicKey(v: String) = _ui.update { it.copy(anthropicKeyInput = v) }
    fun editAnthropicModel(v: String) = _ui.update { it.copy(anthropicModel = v) }
    fun editAzureEndpoint(v: String) = _ui.update { it.copy(azureEndpoint = v) }
    fun editAzureDeployment(v: String) = _ui.update { it.copy(azureDeployment = v) }
    fun editAzureKey(v: String) = _ui.update { it.copy(azureKeyInput = v) }

    /** Persist whatever credentials were edited. Empty key inputs keep the stored key. */
    private suspend fun persistCredentials() {
        val s = _ui.value
        repo.setFreeLlmBaseUrl(s.freeLlmBaseUrl.trim())
        if (s.freeLlmKeyInput.isNotBlank()) repo.setFreeLlmApiKey(s.freeLlmKeyInput)
        if (s.sarvamKeyInput.isNotBlank()) repo.setSarvamApiKey(s.sarvamKeyInput)
        if (s.anthropicKeyInput.isNotBlank()) repo.setApiKey(s.anthropicKeyInput)
        if (s.anthropicModel.isNotBlank()) repo.setLlmModel(s.anthropicModel.trim())
        repo.setAzureEndpoint(s.azureEndpoint.trim())
        repo.setAzureDeploymentName(s.azureDeployment.trim())
        if (s.azureKeyInput.isNotBlank()) repo.setAzureApiKey(s.azureKeyInput)
    }

    fun saveCredentials() = viewModelScope.launch {
        persistCredentials()
        val keep = _ui.value
        reload().join()
        _ui.update { it.copy(freeLlmTest = keep.freeLlmTest, sarvamTest = keep.sarvamTest, savedMessage = "Saved securely") }
    }

    fun clearSavedMessage() = _ui.update { it.copy(savedMessage = null) }

    // ── Real connection tests ────────────────────────────────────────────────

    fun testFreeLlm() = viewModelScope.launch {
        _ui.update { it.copy(freeLlmTest = TestStatus.Running) }
        persistCredentials()
        val result = runCatching {
            withTimeout(45_000) {
                val t0 = System.currentTimeMillis()
                val models = freeLlm.fetchModels().filter { it.available != false }.map { it.id }
                val reply = freeLlm.complete(
                    listOf(ApiMessage(role = "user", content = "Reply with exactly: OK")),
                    systemPrompt = "", tools = emptyList()
                )
                val ms = System.currentTimeMillis() - t0
                val ok = !reply.textContent.isNullOrBlank()
                Triple(models, ok, ms)
            }
        }
        val keep = _ui.value
        reload().join()
        result.fold(
            onSuccess = { (models, replied, ms) ->
                _ui.update {
                    it.copy(
                        freeLlmModels = models,
                        freeLlmTest = if (replied) TestStatus.Passed("${models.size} models · replied in $ms ms")
                        else TestStatus.Failed("Reached the gateway, but the model returned no text."),
                        sarvamTest = keep.sarvamTest
                    )
                }
            },
            onFailure = { e -> _ui.update { it.copy(freeLlmTest = TestStatus.Failed(explain(e)), sarvamTest = keep.sarvamTest) } }
        )
    }

    fun testSarvam() = viewModelScope.launch {
        _ui.update { it.copy(sarvamTest = TestStatus.Running) }
        persistCredentials()
        val result = runCatching {
            withTimeout(60_000) {
                val t0 = System.currentTimeMillis()
                val wav = sarvamSpeech.synthesize("Assissbot test", "en-IN", null)   // Bulbul
                val ttsMs = System.currentTimeMillis() - t0
                val t1 = System.currentTimeMillis()
                val r = sarvam.complete(listOf(ApiMessage(role = "user", content = "Say OK")), "", emptyList())
                val llmMs = System.currentTimeMillis() - t1
                Triple(wav.size > 1000, r.stopReason != null || r.textContent != null, ttsMs to llmMs)
            }
        }
        val keep = _ui.value
        reload().join()
        result.fold(
            onSuccess = { (speech, reasoning, ms) ->
                val parts = listOfNotNull(
                    if (speech) "Voice ✓ ${ms.first} ms" else "Voice ✗",
                    if (reasoning) "Reasoning ✓ ${ms.second} ms" else "Reasoning ✗"
                )
                _ui.update {
                    it.copy(
                        sarvamTest = if (speech || reasoning) TestStatus.Passed(parts.joinToString(" · "))
                        else TestStatus.Failed("Key accepted but no capability responded."),
                        freeLlmTest = keep.freeLlmTest
                    )
                }
            },
            onFailure = { e -> _ui.update { it.copy(sarvamTest = TestStatus.Failed(explain(e)), freeLlmTest = keep.freeLlmTest) } }
        )
    }

    private fun explain(e: Throwable): String = when {
        e is HttpException && e.code() == 401 -> "Key rejected (401). Check the key."
        e is HttpException && e.code() == 403 -> "Access denied (403) for this key."
        e is HttpException && e.code() == 429 -> "Rate limited or quota exhausted (429)."
        e is HttpException -> "Provider error (HTTP ${e.code()})."
        e.message?.contains("401") == true -> "Key rejected (401). Check the key."
        e.message?.contains("429") == true -> "Rate limited or quota exhausted (429)."
        e is java.net.UnknownHostException -> "Can't resolve the host. Check the URL and internet."
        e is java.net.ConnectException -> "Can't connect. Is the gateway running and reachable from this phone?"
        e is java.net.SocketTimeoutException || e is kotlinx.coroutines.TimeoutCancellationException -> "Timed out."
        e is IllegalArgumentException -> e.message ?: "Missing configuration."
        else -> e.message?.take(120) ?: e.javaClass.simpleName
    }
}
