package com.assissbot.app.data.remote.capability

import com.assissbot.app.data.remote.LlmProvider

/**
 * Assissbot Universal AI Gateway — independent capability interfaces.
 *
 * Providers declare which capabilities they support. The agent harness depends on
 * these capability contracts, NOT on any concrete provider, so swapping providers
 * never changes execution, task state, memory, authorization or verification.
 *
 * Phase 2 wires [ReasoningProvider] end-to-end (FreeLLMAPI + Sarvam). The speech,
 * vision and translation contracts are defined here and implemented in later phases
 * (Voice/Intent engines) — see KNOWN_LIMITATIONS.md. Nothing here pretends to work
 * before it is wired.
 */

/** A capability a provider can advertise. */
enum class Capability { REASONING, SPEECH_RECOGNITION, SPEECH_SYNTHESIS, VISION, TRANSLATION }

/** Common surface for every provider adapter. */
interface AiProvider {
    val id: String
    val displayName: String
    val capabilities: Set<Capability>
}

/**
 * Complex reasoning + tool-calling. Extends the existing [LlmProvider] contract so the
 * current agent loop keeps working unchanged while gaining provider metadata.
 */
interface ReasoningProvider : LlmProvider, AiProvider

// ─── Interfaces implemented in later phases (declared now for a stable architecture) ──

interface SpeechRecognitionProvider : AiProvider {
    /** Transcribe PCM audio to text. languageHint e.g. "hi-IN", "te-IN", or null for auto. */
    suspend fun transcribe(pcm: ByteArray, sampleRate: Int, languageHint: String?): String
}

interface SpeechSynthesisProvider : AiProvider {
    /** Synthesize [text] to PCM/WAV bytes in the given language/voice. */
    suspend fun synthesize(text: String, language: String, voice: String?): ByteArray
}

interface VisionProvider : AiProvider {
    /** Describe/answer about an image (e.g. a screenshot) given a prompt. */
    suspend fun describe(imageJpeg: ByteArray, prompt: String): String
}

interface TranslationProvider : AiProvider {
    suspend fun translate(text: String, from: String?, to: String): String
}
