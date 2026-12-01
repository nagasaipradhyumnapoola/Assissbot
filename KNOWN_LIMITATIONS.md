# KNOWN_LIMITATIONS.md — honest gaps

## Not yet verified (built and unit-tested only)
See `PROGRESS.md` → “Built, not yet verified end-to-end”. Treat those as unproven until the test pass.

## Platform / environment
- **Installer is unsigned** → Windows SmartScreen will warn on first run. Needs a code-signing certificate.
- The installer is ~186 MB because the native helper ships self-contained (.NET runtime included).
- Wake word uses Windows' built-in recognizer (on-device, private). Accuracy for the made-up word
  “Assissbot” is untested; alternative phrases (“hey assistant”, “assist bot”) are also accepted.
  It needs an installed Windows speech language (en-US was present on the dev machine).
- Offline dictation fallback depends on installed Windows speech languages — Indian languages are usually
  not available offline; cloud (Sarvam) is required for them.
- Chromium/Electron apps build their accessibility tree lazily; Assissbot retries once, but the very first
  read of such an app can be sparse.
- Some apps expose little or nothing to UI Automation (games, canvas apps, some custom UIs). Assissbot falls
  back to screen-picture description, which needs consent (or the setting) and a vision-capable model.

## AI providers
- The free FreeLLMAPI gateway is shared and can be congested; routing fails over across models and to
  Sarvam, but slow periods still make tasks slower. Quality of planning depends on the model that answers.
- Vision model availability on the gateway was not verified.

## By design (safety)
- Assissbot never reads banking, UPI, payment or password-manager windows, never types passwords/PINs/OTPs,
  and never completes payments — it prepares and hands over.
- Anything consequential needs confirmation every time, at every autonomy level.
- Voice approval needs the card's 3-digit code; a wrong code cancels.

## Feature register gaps (desktop)
Not built yet: Teach-Once workflow recording/replay, community skills, trusted-human handoff, camera
(webcam) document reading, Personal Digital Twin beyond explicit memory, proactive suggestions,
dynamic UI generation. See `docs/FEATURE_MATRIX.md`.

## Android
Post-rename rebuild and device testing not done; accessibility-service automation is subject to
Google Play policy for non-accessibility use.
