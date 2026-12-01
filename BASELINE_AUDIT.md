# BASELINE_AUDIT.md — Baseline audit of the Android starting point

> This file records the verified state of the base codebase as cloned, before
> transformation into Assissbot. Grounded in the actual files, not assumptions.

## Baseline provenance
- Base cloned from an open-source Android agent project (MIT licensed — see `LICENSE`).
  Upstream attribution and license are preserved per that license. Do not strip them.
- Branch: `assissbot` (cut from the base's default branch).

## Verified build (reproducible)
- Toolchain that works on this machine:
  - JDK **17** (Adoptium 17.0.20.1) — required; Gradle 8.7 does **not** run on JDK 25.
    Set `JAVA_HOME` to the JDK 17 path before `./gradlew`.
  - Android SDK at `%LOCALAPPDATA%\Android\Sdk` (platforms 34 + 36 present).
  - `local.properties` must use forward slashes: `sdk.dir=C:/Users/.../Android/Sdk`
    (backslashes are invalid Java-properties escapes and break dependency resolution).
- `./gradlew :app:assembleDebug` → **BUILD SUCCESSFUL**. Only deprecation warnings
  (AutoMirrored icons, `AccessibilityNodeInfo.recycle`, window bar colors). No errors.
- Output APK: `app/build/outputs/apk/debug/app-debug.apk` (~61 MB).

## Stack (from `gradle/libs.versions.toml` + `app/build.gradle.kts`)
- Kotlin 2.0.21, AGP 8.5.2, Gradle 8.7, Compose BOM 2024.11, Material 3.
- Hilt 2.52 (KSP), Room 2.6.1, Retrofit 2.11 + OkHttp 4.12, DataStore, Coroutines 1.9.
- `minSdk 29`, `targetSdk 36` (applicationId since migrated to `com.assissbot.app`).

## Architecture (45 Kotlin files, clean layering) — KEEP, this is the reusable core
```
data/
  local/     Room: AppDatabase, MemoryDao, MessageDao, Converters
  model/     Memory, Message
  remote/    LlmProvider (interface), DelegatingLlmProvider (runtime switch),
             AnthropicLlmProvider, AzureOpenAiLlmProvider, LocalLlmProvider, *ApiService, dto/
  repository/ MemoryRepository, SettingsRepository (DataStore)
di/          AppModule, LlmModule (Hilt)
domain/
  tools/     Tool (contract) + ToolRegistry + 11 tools:
             ScreenTool, OpenAppTool, SmsTool, WhatsAppTool, AlarmTool,
             CalendarTool, ClipboardTool, FileManagerTool, MemoryTool
  usecase/   AgentUseCase  <-- the agent loop (observe→reason→act)
presentation/ chat/, onboarding/, settings/, tile/ (QS tile), voice/ (VoiceInputManager)
service/     AgentForegroundService, FloatingBubbleService, AccessibilityService
ui/theme/    Theme.kt
MainActivity, Application
```

## Strengths to preserve
- Real `LlmProvider` abstraction with a `DelegatingLlmProvider` that switches providers
  at runtime — the right seam for the Universal AI Gateway.
- `AccessibilityService` + `ScreenTool` already implement read/click/input/scroll/tap/nav.
- `ToolRegistry` is a clean plug point for new tools.
- `AgentUseCase` is a working (if command-oriented) agent loop.

## Weaknesses / gaps vs the Assissbot directive
- **Reasoning is single-shot, command-oriented** — no persistent objective/intent model,
  no plan→validate→authorize→verify→recover loop, no stale-screen rejection.
- **No deterministic authorization layer** — the LLM's proposed actions are not validated
  by a local policy before execution. (Highest-priority gap.)
- **No Delta engine** — no semantic screen-change detection; risks re-reading unchanged screens.
- **No Sarvam / FreeLLMAPI providers** — only Anthropic / Azure / a local stub.
- **No structured semantic screen graph** — ScreenTool dumps text; no versioned observations.
- **UI is default Material, not the black/white design system** the directive specifies.
- **Localization leftover**: system prompt + onboarding contain German strings.
- **No Accessibility Mode** (nonvisual-first) as a distinct experience.
- **No tests of substance** beyond the default instrumentation runner wiring.

See `IMPLEMENTATION_PLAN.md` for how these map to phases, and `KNOWN_LIMITATIONS.md`
for what is explicitly NOT yet done.
