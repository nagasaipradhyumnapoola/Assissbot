package com.assissbot.app.data.repository

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.assissbot.app.BuildConfig
import com.assissbot.app.data.remote.LlmProviderType
import com.assissbot.app.data.security.SecretCipher
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

@Singleton
class SettingsRepository @Inject constructor(
    @ApplicationContext private val context: Context
) {
    // ─── Preference keys ─────────────────────────────────────────────────────

    private val KEY_ANTHROPIC_API_KEY    = stringPreferencesKey("anthropic_api_key")
    private val KEY_LLM_MODEL            = stringPreferencesKey("llm_model")
    private val KEY_SELECTED_PROVIDER    = stringPreferencesKey("selected_provider")

    // Azure OpenAI
    private val KEY_AZURE_ENDPOINT       = stringPreferencesKey("azure_endpoint")
    private val KEY_AZURE_DEPLOYMENT     = stringPreferencesKey("azure_deployment_name")
    private val KEY_AZURE_API_KEY        = stringPreferencesKey("azure_api_key")

    // FreeLLMAPI (OpenAI-compatible gateway)
    private val KEY_FREELLM_BASE_URL     = stringPreferencesKey("freellm_base_url")
    private val KEY_FREELLM_API_KEY      = stringPreferencesKey("freellm_api_key")
    private val KEY_FREELLM_MODEL        = stringPreferencesKey("freellm_model")

    // Sarvam AI
    private val KEY_SARVAM_API_KEY       = stringPreferencesKey("sarvam_api_key")
    private val KEY_SARVAM_MODEL         = stringPreferencesKey("sarvam_model")

    // Execution Engine — autonomy level: "guide" | "assist" | "delegate"
    private val KEY_AUTONOMY_LEVEL       = stringPreferencesKey("autonomy_level")

    // Voice Engine
    /** "auto" (Sarvam if key present, else on-device) | "sarvam" | "system" */
    private val KEY_VOICE_PROVIDER       = stringPreferencesKey("voice_provider")
    /** "auto" or a BCP-47 code such as "hi-IN", "te-IN", "en-IN" */
    private val KEY_VOICE_LANGUAGE       = stringPreferencesKey("voice_language")
    private val KEY_SPEECH_RATE          = floatPreferencesKey("speech_rate")
    private val KEY_SPEAK_REPLIES        = booleanPreferencesKey("speak_replies")

    // Experience mode
    /** "normal" | "accessibility" */
    private val KEY_APP_MODE             = stringPreferencesKey("app_mode")
    /** "essential" | "balanced" | "detailed" | "complete" */
    private val KEY_NARRATION_LEVEL      = stringPreferencesKey("narration_level")
    private val KEY_HAPTICS              = booleanPreferencesKey("haptics")
    private val KEY_THEME_MODE           = stringPreferencesKey("theme_mode")

    // ── Onboarding ────────────────────────────────────────────────────────────
    private val KEY_ONBOARDING_DONE      = booleanPreferencesKey("onboarding_done")

    // ── User profile ──────────────────────────────────────────────────────────
    private val KEY_USER_NAME            = stringPreferencesKey("user_name")
    private val KEY_USER_BIO             = stringPreferencesKey("user_bio")

    // ── Agent personality ─────────────────────────────────────────────────────
    private val KEY_AGENT_NAME           = stringPreferencesKey("agent_name")
    private val KEY_AGENT_EMOJI          = stringPreferencesKey("agent_emoji")
    /** One of: "freundlich" | "professionell" | "witzig" | "direkt" */
    private val KEY_AGENT_PERSONALITY    = stringPreferencesKey("agent_personality")

    // ─── Flows ───────────────────────────────────────────────────────────────

    /** Which LLM provider is active: "freellm" | "sarvam" | "anthropic" | "azure" | "local" */
    val selectedProvider: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_SELECTED_PROVIDER] ?: LlmProviderType.FREELLM.id
    }

    // Anthropic
    val apiKey: Flow<String> = context.dataStore.data.map { prefs ->
        SecretCipher.decrypt(prefs[KEY_ANTHROPIC_API_KEY]).ifBlank { BuildConfig.ANTHROPIC_API_KEY }
    }
    val llmModel: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_LLM_MODEL] ?: "claude-haiku-4-5-20251001"
    }

    // Azure OpenAI
    val azureEndpoint: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_AZURE_ENDPOINT] ?: ""
    }
    val azureDeploymentName: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_AZURE_DEPLOYMENT] ?: ""
    }
    val azureApiKey: Flow<String> = context.dataStore.data.map { prefs ->
        SecretCipher.decrypt(prefs[KEY_AZURE_API_KEY])
    }

    // FreeLLMAPI — falls back to build-time defaults (local.properties) for dev/testing
    val freeLlmBaseUrl: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_FREELLM_BASE_URL]?.takeIf { it.isNotBlank() } ?: BuildConfig.FREELLM_BASE_URL
    }
    val freeLlmApiKey: Flow<String> = context.dataStore.data.map { prefs ->
        SecretCipher.decrypt(prefs[KEY_FREELLM_API_KEY]).ifBlank { BuildConfig.FREELLM_API_KEY }
    }
    val freeLlmModel: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_FREELLM_MODEL] ?: "auto"
    }

    // Sarvam AI
    val sarvamApiKey: Flow<String> = context.dataStore.data.map { prefs ->
        SecretCipher.decrypt(prefs[KEY_SARVAM_API_KEY]).ifBlank { BuildConfig.SARVAM_API_KEY }
    }
    val sarvamModel: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_SARVAM_MODEL] ?: "sarvam-105b"
    }

    // Execution Engine autonomy level (default: Assist)
    val autonomyLevel: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_AUTONOMY_LEVEL] ?: "assist"
    }

    // Voice Engine
    val voiceProvider: Flow<String> = context.dataStore.data.map { it[KEY_VOICE_PROVIDER] ?: "auto" }
    val voiceLanguage: Flow<String> = context.dataStore.data.map { it[KEY_VOICE_LANGUAGE] ?: "auto" }
    val speechRate: Flow<Float> = context.dataStore.data.map { it[KEY_SPEECH_RATE] ?: 1.0f }
    val speakReplies: Flow<Boolean> = context.dataStore.data.map { it[KEY_SPEAK_REPLIES] ?: true }

    // Experience mode
    val appMode: Flow<String> = context.dataStore.data.map { it[KEY_APP_MODE] ?: "normal" }
    val narrationLevel: Flow<String> = context.dataStore.data.map { it[KEY_NARRATION_LEVEL] ?: "balanced" }
    val haptics: Flow<Boolean> = context.dataStore.data.map { it[KEY_HAPTICS] ?: true }
    /** "dark" | "light" | "system" | "high_contrast" */
    val themeMode: Flow<String> = context.dataStore.data.map { it[KEY_THEME_MODE] ?: "dark" }

    // Onboarding
    val isOnboardingDone: Flow<Boolean> = context.dataStore.data.map { prefs ->
        prefs[KEY_ONBOARDING_DONE] ?: false
    }

    // User profile
    val userName: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_USER_NAME] ?: ""
    }
    val userBio: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_USER_BIO] ?: ""
    }

    // Agent personality
    val agentName: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_AGENT_NAME] ?: "Assissbot"
    }
    val agentEmoji: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_AGENT_EMOJI] ?: "🐾"
    }
    val agentPersonality: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_AGENT_PERSONALITY] ?: "freundlich"
    }

    // ─── Setters ─────────────────────────────────────────────────────────────

    suspend fun setSelectedProvider(provider: String) {
        context.dataStore.edit { it[KEY_SELECTED_PROVIDER] = provider }
    }

    // Anthropic
    suspend fun setApiKey(key: String) {
        context.dataStore.edit { it[KEY_ANTHROPIC_API_KEY] = SecretCipher.encrypt(key.trim()) }
    }
    suspend fun setLlmModel(model: String) {
        context.dataStore.edit { it[KEY_LLM_MODEL] = model }
    }

    // Azure
    suspend fun setAzureEndpoint(endpoint: String) {
        context.dataStore.edit { it[KEY_AZURE_ENDPOINT] = endpoint }
    }
    suspend fun setAzureDeploymentName(name: String) {
        context.dataStore.edit { it[KEY_AZURE_DEPLOYMENT] = name }
    }
    suspend fun setAzureApiKey(key: String) {
        context.dataStore.edit { it[KEY_AZURE_API_KEY] = SecretCipher.encrypt(key.trim()) }
    }

    // FreeLLMAPI
    suspend fun setFreeLlmBaseUrl(url: String) {
        context.dataStore.edit { it[KEY_FREELLM_BASE_URL] = url }
    }
    suspend fun setFreeLlmApiKey(key: String) {
        context.dataStore.edit { it[KEY_FREELLM_API_KEY] = SecretCipher.encrypt(key.trim()) }
    }
    suspend fun setFreeLlmModel(model: String) {
        context.dataStore.edit { it[KEY_FREELLM_MODEL] = model }
    }

    // Sarvam
    suspend fun setSarvamApiKey(key: String) {
        context.dataStore.edit { it[KEY_SARVAM_API_KEY] = SecretCipher.encrypt(key.trim()) }
    }
    suspend fun setSarvamModel(model: String) {
        context.dataStore.edit { it[KEY_SARVAM_MODEL] = model }
    }

    // Execution Engine
    suspend fun setAutonomyLevel(level: String) {
        context.dataStore.edit { it[KEY_AUTONOMY_LEVEL] = level }
    }

    // Voice Engine
    suspend fun setVoiceProvider(v: String) { context.dataStore.edit { it[KEY_VOICE_PROVIDER] = v } }
    suspend fun setVoiceLanguage(v: String) { context.dataStore.edit { it[KEY_VOICE_LANGUAGE] = v } }
    suspend fun setSpeechRate(v: Float) { context.dataStore.edit { it[KEY_SPEECH_RATE] = v.coerceIn(0.5f, 2.0f) } }
    suspend fun setSpeakReplies(v: Boolean) { context.dataStore.edit { it[KEY_SPEAK_REPLIES] = v } }

    // Experience mode
    suspend fun setAppMode(v: String) { context.dataStore.edit { it[KEY_APP_MODE] = v } }
    suspend fun setNarrationLevel(v: String) { context.dataStore.edit { it[KEY_NARRATION_LEVEL] = v } }
    suspend fun setHaptics(v: Boolean) { context.dataStore.edit { it[KEY_HAPTICS] = v } }
    suspend fun setThemeMode(v: String) { context.dataStore.edit { it[KEY_THEME_MODE] = v } }

    // Onboarding
    suspend fun setOnboardingDone(done: Boolean) {
        context.dataStore.edit { it[KEY_ONBOARDING_DONE] = done }
    }

    // User profile
    suspend fun setUserName(name: String) {
        context.dataStore.edit { it[KEY_USER_NAME] = name }
    }
    suspend fun setUserBio(bio: String) {
        context.dataStore.edit { it[KEY_USER_BIO] = bio }
    }

    // Agent personality
    suspend fun setAgentName(name: String) {
        context.dataStore.edit { it[KEY_AGENT_NAME] = name }
    }
    suspend fun setAgentEmoji(emoji: String) {
        context.dataStore.edit { it[KEY_AGENT_EMOJI] = emoji }
    }
    suspend fun setAgentPersonality(personality: String) {
        context.dataStore.edit { it[KEY_AGENT_PERSONALITY] = personality }
    }
}
