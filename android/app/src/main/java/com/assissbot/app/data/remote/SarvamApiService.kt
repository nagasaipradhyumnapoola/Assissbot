package com.assissbot.app.data.remote

import com.assissbot.app.data.remote.dto.AzureChatRequest
import com.assissbot.app.data.remote.dto.AzureChatResponse
import retrofit2.http.Body
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Url

/**
 * Sarvam AI — OpenAI-compatible chat completions.
 *
 * Base: https://api.sarvam.ai/v1
 * Auth: `api-subscription-key: <key>` header (NOT Bearer; distinct from FreeLLMAPI).
 * Reasoning model default: "sarvam-105b" ("sarvam-m" is deprecated).
 *
 * Speech (Saaras STT / Bulbul TTS) are separate endpoints wired in the Voice phase.
 */
interface SarvamApiService {

    @POST
    suspend fun chatCompletion(
        @Url url: String,
        @Header("api-subscription-key") subscriptionKey: String,
        @Body request: AzureChatRequest
    ): AzureChatResponse
}
