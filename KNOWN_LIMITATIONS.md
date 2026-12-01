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
Not built yet: community skills, Personal Digital Twin beyond explicit memory, proactive suggestions,
dynamic UI generation. See `docs/FEATURE_MATRIX.md`.

## New features — known limits (built, not yet verified end-to-end)
- **Teach Once** records UI Automation *invoke*, *selection* and *focus/value* events. Apps that do not raise
  them (some Chromium pages, custom-drawn UIs) record few or no steps. Keystrokes are never recorded, so a
  step done only by a shortcut key is missed. Replay is model-driven (adapts to UI changes) rather than a
  byte-exact macro, so it inherits the model's speed and reliability. While recording, Assissbot refuses
  other requests so its own clicks are not recorded.
- **Task recovery** keeps the goal and the step labels for 24 h. Conversation history is not restored; the
  resumed run re-reads the screen and relies on step labels marked “do not repeat” to avoid doing a
  consequential step twice.
- **Trusted-person handoff** prepares a mail draft in the default mail app (mailto:). Without a configured
  mail app nothing opens. The user (or Assissbot, after confirmation) sends it.
- **Camera reading** needs a webcam and Windows camera permission for desktop apps; quality depends on
  lighting and the vision model. A spoken “read this …” counts as consent; the model may only use the
  camera on its own after a confirmation (or the “Allow camera photos” setting).

## Android
Post-rename unit tests pass (43/43, JDK 17); device testing not done; accessibility-service automation is subject to
Google Play policy for non-accessibility use.
