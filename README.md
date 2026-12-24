# Assissbot

**A voice-controlled Windows assistant that helps people use their computer hands-free.**
Designed first for blind and low-vision users. It can read interface elements, navigate apps and check the result of requested actions.

Say **“Hey Assissbot”** from anywhere, ask for what you want, and Assissbot reads the screen, opens apps,
clicks, types and navigates — then tells you what happened. Anything that sends, pays, posts, likes or
deletes waits for your explicit confirmation.

---

## What it does

| | |
|---|---|
| **Hands-free, 24/7** | On-device wake word (“Hey Assissbot”) and spoken “stop”. Starts with Windows, hidden in the tray, already listening. Works with the window hidden. |
| **Operates real apps** | Reads any app's interface through Windows UI Automation and clicks, types, scrolls, switches windows and launches installed apps. |
| **Verified outcomes** | After every action it re-reads the screen and reports what actually changed. A drafted email is never called “sent”. |
| **Safety gate** | A local, model-independent policy decides before anything runs. Sending, buying, posting, liking, deleting, terminals, system settings, banking and password apps always need your confirmation — by click, or by voice with a 3-digit code. |
| **Delta engine** | Notices what changed on screen — new dialogs, errors, and price changes (“Total increased from ₹199 to ₹239, +₹40”) — and never repeats unchanged screens. |
| **Accessibility mode** | Speaks screen changes and notifications, earcons for listening/working/stopped, spoken confirmations, “what changed?”, “what did you skip?”, “read everything”. |
| **Voice** | Sarvam Saaras (speech-to-text) and Bulbul (voice) for English and 10 Indian languages, Hinglish welcome; Windows offline speech as fallback. |
| **Undo** | “Undo that” reverses file changes, reminders, memory, clipboard and typed text. Irreversible actions are explained, not faked. |
| **Screen description** | For apps that don't expose their interface, describes a picture of the window (asks first; never for banking or password apps). |
| **Activity & memory** | Every request, action, check, block and approval is logged on this PC. Memories are visible, deletable and exportable. |
| **Offline commands** | Stop, repeat, back, home, open an app, switch window, what changed, undo — instant, no AI call. |

## Install (Windows 10/11, x64)

Run `Assissbot-Setup-1.0.0.exe` (built into `desktop/dist/`). On first launch, onboarding asks for:
mode (Normal / Accessibility), language, your name (optional) and AI keys.

### AI providers (bring your own keys)
- **FreeLLMAPI** — an OpenAI-compatible gateway (URL + unified key). Assissbot routes across fast
  tool-calling models with automatic failover.
- **Sarvam AI** — one key for Indian-language speech, voice and reasoning.

Keys are encrypted with Windows DPAPI for your account and never sent to the AI as text.
Test connections and pick models in **Settings → Provider Studio**.

## Build from source

```
cd desktop
npm install
node node_modules/electron/install.js   # npm 11 skips Electron's download script
npm run helper                          # publishes the native helper (.NET 10 SDK)
npm run build
npm test
npm run dist                            # → desktop/dist/Assissbot-Setup-<version>.exe
```

For development, put test keys in `desktop/.dev-secrets.json` (gitignored):
`{ "freeLlmBaseUrl": "...", "freeLlmKey": "...", "sarvamKey": "..." }`.

## Repository layout

```
desktop/            Windows app (primary)
  helper/           C# .NET 10 native helper: UI Automation, input, launch, wake word, toasts
  src/main/core/    agent harness, policy, delta, perception, providers, tools, store
  src/renderer/     React + shadcn-style UI (Radix, Tailwind 4)
  tests/            vitest
android/            Android version (Kotlin/Compose) — same engines, phone automation
docs/               architecture, security model, feature & test matrices
```

## Honest status

See [`PROGRESS.md`](PROGRESS.md) and [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md). Several features are
built but not yet verified end-to-end; they are listed there explicitly.

## License

MIT — see [`LICENSE`](LICENSE). Contains open-source software; the original copyright notice is preserved.
