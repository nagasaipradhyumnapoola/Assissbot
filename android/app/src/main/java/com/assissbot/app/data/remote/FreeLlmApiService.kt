package com.assissbot.app.data.remote

import com.assissbot.app.data.remote.dto.AzureChatRequest
import com.assissbot.app.data.remote.dto.AzureChatResponse
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Url

/**
 * FreeLLMAPI — an OpenAI-compatible gateway.
 *
 * Standard OpenAI wire format, so we reuse the OpenAI request/response DTOs
 * ([AzureChatRequest] / [AzureChatResponse]) rather than duplicating them.
 *
 * Auth: `Authorization: Bearer <unified-key>` (unlike Azure's `api-key` header).
 * URL is passed at call time via @Url (base + "/chat/completions", base + "/models").
 */
interface FreeLlmApiService {

    @POST
    suspend fun chatCompletion(
        @Url url: String,
        @Header("Authorization") authorization: String,
        @Body request: AzureChatRequest
    ): AzureChatResponse

    @GET
    suspend fun listModels(
        @Url url: String,
        @Header("Authorization") authorization: String
    ): ModelsResponse
}

data class ModelsResponse(val `object`: String?, val data: List<ModelEntry>)
data class ModelEntry(val id: String, val name: String?, val available: Boolean?)
