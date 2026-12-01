# CLAUDE.md — Engineering context for Assissbot

Assissbot is a voice-native, accessibility-first assistant that operates the user's apps and verifies
outcomes. **Primary product: the Windows desktop app in `desktop/`.** An Android version lives in `android/`.
Target user: a blind person using a laptop 24/7, hands-free. Action reliability is the product; the AI
model is interchangeable.

## Ground rules (enforce these)
- **Never fabricate** results, outcomes, completed features or test results. `PROGRESS.md` separates
  *Verified* from *Built, not verified*. Keep it honest.
- **Never mention the upstream base project** by name anywhere in the repo. Keep `LICENSE` (MIT notice) intact.
- **The AI proposes; local policy decides** (`desktop/src/main/core/policy.ts`). Consequential actions
  (send/pay/order/post/like/delete, terminals, system settings, banking/password apps, Enter outside editors
  or the browser's own address bar) always need explicit confirmation. Unknown → consequential.
- **Policy and executor resolve targets identically** (`perception.resolve` / `byNumber`), approvals are
  single-use and bound to the exact window + element shown on the card.
- **Privacy:** private apps (banking/UPI/password managers) are never captured; passwords/PINs/OTPs redacted;
  secrets in DPAPI (`safeStorage`); notification text spoken on-device only; screenshots need consent.
- Secrets never in git: `desktop/.dev-secrets.json`, `android/local.properties` are gitignored.
- Every commit is reviewed by an automated security reviewer — fix findings, don't dismiss them.

## Desktop build (verified on this machine)
```
cd desktop
npm install && node node_modules/electron/install.js
npm run helper     # .NET 10 SDK → resources/helper/assissbot-uia.exe
npm run build && npm test
npm run dist       # NSIS installer → dist/
```
Dev helper path (no publish needed): `helper/AssissbotUia/bin/Release/net10.0-windows/assissbot-uia.exe`.
Kill `assissbot-uia.exe` before rebuilding the helper (file lock).

## Where things live (desktop)
- `src/main/core/agent.ts` — verified action loop (gate → act → re-observe → verify → recover), local commands.
- `src/main/core/policy.ts` + `sensitive.ts` — authorization + app categories + redaction.
- `src/main/core/perception.ts` + `delta.ts` — semantic screen model, versions, Delta engine.
- `src/main/core/llm.ts` — FreeLLMAPI/Sarvam routing (fast chain, circuit breaker, failover), vision, speech.
- `src/main/core/tools.ts` — tool specs + executors + Voice Undo.
- `src/main/index.ts` — windows, companion pill, tray, hotkey, hands-free, narration, IPC.
- `helper/AssissbotUia/Program.cs` — UIA observe/click/type/keys/focus/launch, wake word, toasts, dictation.
- `src/renderer/` — UI (shadcn-style components, Tailwind 4 tokens in `styles.css`).

## Docs to keep current
`PROGRESS.md`, `KNOWN_LIMITATIONS.md`, `IMPLEMENTATION_PLAN.md`, `docs/*` (architecture, security model,
feature matrix, test matrix, design system).
