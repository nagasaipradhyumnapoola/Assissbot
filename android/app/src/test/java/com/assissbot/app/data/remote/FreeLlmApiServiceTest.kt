package com.assissbot.app.data.remote

import com.google.gson.Gson
import com.assissbot.app.data.remote.dto.AzureChatMessage
import com.assissbot.app.data.remote.dto.AzureChatRequest
import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

/** Wire-contract tests for the OpenAI-compatible FreeLLMAPI gateway (scenarios 7, 8). */
class FreeLlmApiServiceTest {

    private lateinit var server: MockWebServer
    private lateinit var service: FreeLlmApiService

    @Before
    fun setUp() {
        server = MockWebServer().apply { start() }
        service = Retrofit.Builder()
            .baseUrl(server.url("/"))
            .client(OkHttpClient())
            .addConverterFactory(GsonConverterFactory.create(Gson()))
            .build()
            .create(FreeLlmApiService::class.java)
    }

    @After
    fun tearDown() = server.shutdown()

    @Test
    fun discoversModels_withBearerAuth() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"object":"list","data":[{"id":"auto","name":"Auto","available":true},{"id":"glm-5.3-flash","name":"GLM","available":true}]}"""
            )
        )
        val models = service.listModels(server.url("/v1/models").toString(), "Bearer test-key").data
        assertEquals(listOf("auto", "glm-5.3-flash"), models.map { it.id })

        val req = server.takeRequest()
        assertEquals("Bearer test-key", req.getHeader("Authorization"))
        assertEquals("/v1/models", req.path)
    }

    @Test
    fun parsesToolCalls_fromChatCompletion() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"id":"x","object":"chat.completion","created":1,"model":"auto",
                   "choices":[{"index":0,"finish_reason":"tool_calls","message":{"role":"assistant","content":null,
                   "tool_calls":[{"id":"call_1","type":"function","function":{"name":"open_app","arguments":"{\"app_name\":\"Clock\"}"}}]}}],
                   "usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}"""
            )
        )
        val res = service.chatCompletion(
            server.url("/v1/chat/completions").toString(),
            "Bearer k",
            AzureChatRequest(model = "auto", messages = listOf(AzureChatMessage("user", "open clock")))
        )
        val call = res.choices.first().message.toolCalls!!.first()
        assertEquals("open_app", call.function.name)
        assertTrue(call.function.arguments.contains("Clock"))

        val body = server.takeRequest().body.readUtf8()
        assertTrue("model must be sent in body", body.contains("\"model\":\"auto\""))
    }

    @Test
    fun invalidCredentials_surfaceAs401() = runTest {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":{"message":"bad key"}}"""))
        try {
            service.listModels(server.url("/v1/models").toString(), "Bearer wrong")
            fail("expected HttpException")
        } catch (e: HttpException) {
            assertEquals(401, e.code())
        }
    }
}
