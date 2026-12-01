package com.assissbot.app.data.remote

import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import com.assissbot.app.data.remote.capability.Capability
import com.assissbot.app.data.remote.capability.ReasoningProvider
import com.assissbot.app.data.remote.dto.*
import com.assissbot.app.data.repository.SettingsRepository
import kotlinx.coroutines.flow.first
import javax.inject.Inject
import javax.inject.Singleton

/**
 * ReasoningProvider backed by Sarvam AI (OpenAI-compatible chat completions).
 *
 * A single Sarvam key (from Provider Studio or the build-time default) is enough —
 * no FreeLLMAPI required. Speech capabilities are added in the Voice phase; this
 * adapter advertises REASONING only, honestly, until those are wired.
 */
@Singleton
class SarvamProvider @Inject constructor(
    private val apiService: SarvamApiService,
    private val settingsRepository: SettingsRepository,
    private val gson: Gson
) : ReasoningProvider {

    override val id = LlmProviderType.SARVAM.id
    override val displayName = LlmProviderType.SARVAM.displayName
    override val name = "Sarvam AI"
    override val capabilities = setOf(Capability.REASONING)

    private val base = "https://api.sarvam.ai/v1"

    private suspend fun apiKey() = settingsRepository.sarvamApiKey.first().trim()
    private suspend fun model() = settingsRepository.sarvamModel.first().trim().ifBlank { "sarvam-105b" }

    override suspend fun complete(
        messages: List<ApiMessage>,
        systemPrompt: String,
        tools: List<ApiTool>
    ): LlmResponse {
        val key = apiKey()
        require(key.isNotBlank()) { "Sarvam key not set. Add it in Provider Studio." }

        val chatMessages = mutableListOf<AzureChatMessage>()
        if (systemPrompt.isNotBlank()) {
            chatMessages += AzureChatMessage(role = "system", content = systemPrompt)
        }
        chatMessages += messages.map { it.toOpenAiChatMessage() }

        val apiTools = tools.map { tool ->
            AzureTool(
                function = AzureFunction(
                    name = tool.name,
                    description = tool.description,
                    parameters = AzureFunctionParameters(
                        properties = tool.inputSchema.properties.mapValues { (_, prop) ->
                            AzureFunctionProperty(type = prop.type, description = prop.description)
                        },
                        required = tool.inputSchema.required
                    )
                )
            )
        }

        val request = AzureChatRequest(
            model = model(),
            messages = chatMessages,
            tools = apiTools.ifEmpty { null }
        )

        val response = apiService.chatCompletion(
            url = "$base/chat/completions",
            subscriptionKey = key,
            request = request
        )

        val choice = response.choices.firstOrNull()
            ?: return LlmResponse(textContent = null, stopReason = "no_choices")

        val textContent = choice.message.content?.takeIf { it.isNotBlank() }

        val toolCalls = choice.message.toolCalls?.map { call ->
            val inputMap: Map<String, Any> = try {
                val type = object : TypeToken<Map<String, Any>>() {}.type
                gson.fromJson(call.function.arguments, type) ?: emptyMap()
            } catch (e: Exception) {
                emptyMap()
            }
            ToolCallRequest(id = call.id, toolName = call.function.name, input = inputMap)
        } ?: emptyList()

        return LlmResponse(
            textContent = textContent,
            toolCalls = toolCalls,
            stopReason = choice.finishReason,
            rawProviderData = choice.message
        )
    }

    override suspend fun buildContinuationMessages(
        response: LlmResponse,
        toolResults: List<ToolResultEntry>
    ): List<ApiMessage> {
        val rawMessage = response.rawProviderData as? AzureResponseMessage
        val assistantMsg = ApiMessage(
            role = "assistant",
            content = rawMessage?.content ?: "",
            azureToolCalls = rawMessage?.toolCalls
        )
        val toolMsgs = toolResults.map { entry ->
            ApiMessage(role = "tool", content = entry.content, toolCallId = entry.toolCallId)
        }
        return listOf(assistantMsg) + toolMsgs
    }

    private fun ApiMessage.toOpenAiChatMessage(): AzureChatMessage = when {
        role == "tool" -> AzureChatMessage(
            role = "tool",
            content = content as? String ?: content.toString(),
            toolCallId = toolCallId
        )
        azureToolCalls != null -> {
            @Suppress("UNCHECKED_CAST")
            AzureChatMessage(
                role = "assistant",
                content = null,
                toolCalls = azureToolCalls as? List<AzureToolCall>
            )
        }
        else -> AzureChatMessage(
            role = role,
            content = if (content is String) content else null
        )
    }
}
