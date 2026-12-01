# PROGRESS.md — Assissbot build log (source of truth)

Only things listed under **Verified** were actually observed working. **Built** means code exists,
compiles, and passes unit tests, but was not exercised end-to-end.

## Platform decision (Dec 2026)
The primary product is the **Windows desktop app** (`desktop/`). An Android version (`android/`) was built
first and is kept; it shares the same engine design.

## Desktop — Verified
- App builds (electron-vite), both TypeScript projects typecheck, **25/25 unit tests** pass.
- Native helper builds; reads real windows via UI Automation (e.g. Brave page elements, the Assissbot window).
- App launches; onboarding completed through its real buttons (driven via UI Automation); home renders as designed.
- End-to-end: “Open Calculator…” → Calculator launched and its window verified in front; the next step was
  correctly blocked by the policy (model invented an unknown tool → fail-safe). Unknown-tool handling then fixed.
- End-to-end: “Open Notepad and type…” → Notepad launched; exposed three defects, all fixed since
  (early re-observe, ambiguous window focus, slow model routing).
- FreeLLMAPI model benchmark with the real tool schema: `gpt-oss-120b` ~3 s, `mistral-small-3.2-24b` ~0.6 s,
  `llama-4-scout` ~0.7 s; `auto` was timing out → smart routing chain + circuit breaker added.
- Sarvam: tool calling works (`sarvam-105b`, ~1.1 s); Bulbul v3 TTS → Saaras v3 STT round trip returned the exact
  Hindi sentence (verified during the Android phase; same API).
- On-device wake listener starts/stops (en-US recognizer present).
- Installer builds: `desktop/dist/Assissbot-Setup-1.0.0.exe` (NSIS x64, unsigned).

## Desktop — Built, not yet verified end-to-end
- Multi-step web task (Brave → X → find 2nd post → like with confirmation). The first runs were interrupted;
  the defects found are fixed (numbered element targeting, social verbs gated, no up-front permission asking).
- Hands-free: wake-word accuracy, spoken stop, follow-up listening, earcons, voice approval with 3-digit code.
- Microphone capture + VAD in the desktop app, Sarvam STT/TTS from the app, Windows offline dictation fallback.
- Notification read-out (toast watcher), notifications tool.
- Screen description via vision models.
- Voice Undo flows, reminders firing, memory manager, start-with-Windows, installer install/uninstall.

## Android — status
Rebranded, FreeLLMAPI + Sarvam providers, execution policy, Delta engine, voice engine, redesigned UI.
40/40 unit tests passed before the package rename; post-rename rebuild not re-verified.

## Security
Every commit was reviewed by an automated security reviewer; all reported findings were fixed
(see git log). Notable: arbitrary-launch fix in `open_app`, key allowlist, spoof-proof address-bar check,
approvals bound to window + element, crypto voice codes, notification privacy, private-app capture ban.

## Next
1. Test pass (after build-out): the multi-step X task, hands-free loop, notifications, vision, installer.
2. UI polish pass.
3. Code signing for the installer (removes SmartScreen warning).
