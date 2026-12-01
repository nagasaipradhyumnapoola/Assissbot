package com.assissbot.app.presentation.chat

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.assissbot.app.data.local.MessageDao
import com.assissbot.app.data.model.Message
import com.assissbot.app.data.repository.SettingsRepository
import com.assissbot.app.domain.usecase.AgentEvent
import com.assissbot.app.service.AssissbotAccessibilityService
import com.assissbot.app.domain.usecase.AgentUseCase
import com.assissbot.app.presentation.voice.VoiceInputManager
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import java.util.UUID
import javax.inject.Inject

/** A consequential action the agent proposed, blocked until the user explicitly confirms. */
data class PendingAuthorization(
    val toolName: String,
    val reason: String,
    val signature: String,
    val summary: String
)

/** Genuine runtime phases — each is set only by a real engine event, never simulated. */
enum class AgentPhase { IDLE, UNDERSTANDING, EXECUTING, AWAITING_CONFIRMATION, FAILED }

data class ChatUiState(
    val messages: List<Message> = emptyList(),
    val isLoading: Boolean = false,
    val phase: AgentPhase = AgentPhase.IDLE,
    /** Human-readable description of the action currently executing. */
    val liveStep: String? = null,
    val currentToolStatus: String? = null,
    val error: String? = null,
    val sessionId: String = UUID.randomUUID().toString(),
    val isAccessibilityEnabled: Boolean = false,
    val isAgentServiceRunning: Boolean = false,
    val pendingAuthorization: PendingAuthorization? = null
)

@HiltViewModel
class ChatViewModel @Inject constructor(
    private val agentUseCase: AgentUseCase,
    private val messageDao: MessageDao,
    private val settingsRepository: SettingsRepository,
    val voiceInputManager: VoiceInputManager
) : ViewModel() {

    private val _uiState = MutableStateFlow(ChatUiState())
    val uiState: StateFlow<ChatUiState> = _uiState.asStateFlow()

    /** First user message per session – used for the history bottom sheet. */
    val sessionPreviews: StateFlow<List<Message>> = messageDao
        .getSessionPreviews()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val userName: StateFlow<String> = settingsRepository.userName
        .stateIn(viewModelScope, SharingStarted.Eagerly, "")

    /** "normal" | "accessibility" */
    val appMode: StateFlow<String> = settingsRepository.appMode
        .stateIn(viewModelScope, SharingStarted.Eagerly, "normal")

    val providerName: StateFlow<String> = settingsRepository.selectedProvider
        .map { id -> com.assissbot.app.data.remote.LlmProviderType.entries.firstOrNull { it.id == id }?.displayName ?: id }
        .stateIn(viewModelScope, SharingStarted.Eagerly, "")

    init {
        // Observe messages from DB — switch to the new session's flow whenever sessionId changes.
        // flatMapLatest cancels the old DB flow and starts a new one; distinctUntilChanged
        // prevents re-subscription when messages update (which would also change _uiState).
        viewModelScope.launch {
            _uiState
                .map { it.sessionId }
                .distinctUntilChanged()
                .flatMapLatest { sessionId ->
                    messageDao.getMessagesForSession(sessionId)
                }
                .collect { messages ->
                    _uiState.update { it.copy(messages = messages) }
                }
        }
        viewModelScope.launch {
            AssissbotAccessibilityService.instance.collect { service ->
                _uiState.update { it.copy(isAccessibilityEnabled = service != null) }
            }
        }
        viewModelScope.launch {
            com.assissbot.app.service.AgentForegroundService.isRunning.collect { running ->
                _uiState.update { it.copy(isAgentServiceRunning = running) }
            }
        }
        viewModelScope.launch {
            voiceInputManager.voiceTrigger.collect { triggeredAt ->
                if (System.currentTimeMillis() - triggeredAt < 5_000L) startVoiceInput()
            }
        }
    }

    // ── Text message ──────────────────────────────────────────────────────────

    fun sendMessage(userInput: String) = runAgent(userInput, approvedSignatures = emptySet())

    /** User explicitly confirms the pending consequential action (bound to its exact signature). */
    fun approvePendingAction() {
        val pending = _uiState.value.pendingAuthorization ?: return
        _uiState.update { it.copy(pendingAuthorization = null) }
        runAgent("Yes, I confirm. Go ahead with exactly that.", approvedSignatures = setOf(pending.signature))
    }

    /** User declines the pending action. Nothing is executed. */
    fun denyPendingAction() {
        if (_uiState.value.pendingAuthorization == null) return
        _uiState.update { it.copy(pendingAuthorization = null) }
        runAgent("No, don't do that.", approvedSignatures = emptySet())
    }

    /** Immediately stop everything: the running task, listening and speaking (global stop). */
    fun stopAgent() {
        agentUseCase.stop()
        voiceInputManager.stopListening()
        voiceInputManager.stopSpeaking()
        _uiState.update { it.copy(isLoading = false, phase = AgentPhase.IDLE, liveStep = null) }
    }

    private fun runAgent(userInput: String, approvedSignatures: Set<String>) {
        if (userInput.isBlank() || _uiState.value.isLoading) return

        val sessionId = _uiState.value.sessionId
        _uiState.update { it.copy(isLoading = true, error = null, currentToolStatus = null) }

        viewModelScope.launch {
            val selectedProvider = settingsRepository.selectedProvider.first()
            val anthropicKey = settingsRepository.apiKey.first()
            if (selectedProvider == com.assissbot.app.data.remote.LlmProviderType.ANTHROPIC.id
                && anthropicKey.isBlank()
            ) {
                _uiState.update {
                    it.copy(isLoading = false, error = "No Anthropic key set. Add one in Provider Studio or pick another provider.")
                }
                return@launch
            }

            agentUseCase.processMessage(userInput, sessionId, approvedSignatures).collect { event ->
                when (event) {
                    is AgentEvent.Thinking -> _uiState.update {
                        it.copy(phase = AgentPhase.UNDERSTANDING, liveStep = null, currentToolStatus = "Understanding…")
                    }
                    is AgentEvent.ToolCall -> _uiState.update {
                        val label = StepLabels.describe(event.toolName, event.input)
                        it.copy(phase = AgentPhase.EXECUTING, liveStep = label, currentToolStatus = label)
                    }
                    is AgentEvent.ToolResult -> _uiState.update {
                        // Back to reasoning about the verified result.
                        it.copy(phase = AgentPhase.UNDERSTANDING, liveStep = null,
                            currentToolStatus = if (event.success) "Checked result" else "Step failed — recovering")
                    }
                    is AgentEvent.AuthorizationRequired -> _uiState.update {
                        it.copy(
                            phase = AgentPhase.AWAITING_CONFIRMATION,
                            liveStep = null,
                            currentToolStatus = "Awaiting your confirmation",
                            pendingAuthorization = PendingAuthorization(
                                toolName = event.toolName,
                                reason = event.reason,
                                signature = event.signature,
                                summary = describeAction(event.toolName, event.input)
                            )
                        )
                    }
                    is AgentEvent.FinalResponse -> {
                        _uiState.update {
                            it.copy(isLoading = false, currentToolStatus = null, liveStep = null,
                                phase = if (it.pendingAuthorization != null) AgentPhase.AWAITING_CONFIRMATION else AgentPhase.IDLE)
                        }
                        voiceInputManager.speak(event.text)
                    }
                    is AgentEvent.Error -> _uiState.update {
                        it.copy(isLoading = false, currentToolStatus = null, liveStep = null,
                            phase = AgentPhase.FAILED, error = event.message)
                    }
                    is AgentEvent.Stopped -> _uiState.update {
                        it.copy(isLoading = false, currentToolStatus = null, liveStep = null,
                            phase = AgentPhase.IDLE, pendingAuthorization = null)
                    }
                }
            }
            // Flow ended without a final response (e.g. stopped) — make sure we're not stuck loading.
            _uiState.update { it.copy(isLoading = false, phase = if (it.phase == AgentPhase.EXECUTING || it.phase == AgentPhase.UNDERSTANDING) AgentPhase.IDLE else it.phase) }
        }
    }

    /**
     * Human-readable description of a proposed action. The headline uses the tool's real
     * parameter names; the details line always lists EVERY input the approval is bound to,
     * so nothing in the signature is hidden from the user.
     */
    private fun describeAction(toolName: String, input: Map<String, Any>): String {
        // Mirror the tool's resolution order exactly: phone wins over contact_name.
        val phone = (input["phone"] as? String)?.takeIf { it.isNotBlank() }
        val name = (input["contact_name"] as? String)?.takeIf { it.isNotBlank() }
        val recipient = when {
            phone != null && name != null -> "$phone (labelled \"$name\" — the number is what will be used)"
            phone != null -> phone
            name != null -> "\"$name\" (you will pick the chat in WhatsApp)"
            else -> "?"
        }
        val headline = when (toolName) {
            "send_whatsapp" -> "Send WhatsApp to $recipient: \"${input["message"] ?: ""}\""
            "sms" -> "Send SMS to ${input["phone"] ?: "?"}: \"${input["message"] ?: ""}\""
            "file_manager" -> {
                val verb = (input["action"] as? String)?.replaceFirstChar { it.uppercase() } ?: "Modify"
                val path = listOfNotNull(input["subfolder"] as? String, input["filename"] as? String).joinToString("/")
                "$verb file ${path.ifBlank { "?" }}"
            }
            "control_screen" -> {
                val target = input["query"] ?: input["text"] ?: input["x"]?.let { "(${input["x"]}, ${input["y"]})" } ?: ""
                "${(input["action"] as? String)?.replaceFirstChar { it.uppercase() } ?: "Act"} on screen: $target"
            }
            else -> toolName
        }
        val details = input.entries.sortedBy { it.key }.joinToString("; ") { "${it.key}=${it.value}" }
        return "$headline\nDetails: $details"
    }

    // ── Voice input ───────────────────────────────────────────────────────────

    fun startVoiceInput() = voiceInputManager.startListening { sendMessage(it) }
    fun stopVoiceInput()  = voiceInputManager.stopListening()
    fun toggleTts()       = voiceInputManager.setTtsEnabled(!voiceInputManager.ttsEnabled.value)

    // ── Session management ────────────────────────────────────────────────────

    fun startNewSession() {
        _uiState.update { current ->
            ChatUiState(
                sessionId              = UUID.randomUUID().toString(),
                isAccessibilityEnabled = current.isAccessibilityEnabled,
                isAgentServiceRunning  = current.isAgentServiceRunning
            )
        }
    }

    fun loadSession(sessionId: String) {
        _uiState.update { current ->
            ChatUiState(
                sessionId              = sessionId,
                isAccessibilityEnabled = current.isAccessibilityEnabled,
                isAgentServiceRunning  = current.isAgentServiceRunning
            )
        }
    }

    fun deleteSession(sessionId: String) {
        viewModelScope.launch {
            messageDao.deleteSession(sessionId)
            if (_uiState.value.sessionId == sessionId) startNewSession()
        }
    }

    fun clearCurrentSession() {
        viewModelScope.launch { messageDao.clearSession(_uiState.value.sessionId) }
    }

    fun clearError() {
        _uiState.update { it.copy(error = null) }
    }
}
