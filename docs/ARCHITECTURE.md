# Architecture (desktop)

```
 Microphone ──► Renderer (React)                     Main process (Node/Electron)                 Native helper (C# .NET 10)
               ├ AudioWorklet + on-device VAD ──pcm──► voice:transcribe ─► Sarvam Saaras STT
               ├ Earcons, orb (real amplitude)          voice:speak ─────► Sarvam Bulbul TTS (or Windows voice)
               └ UI: Home / Activity / Settings         │
                                                       ▼
                                                  Agent harness (agent.ts)
                                                  ├ Local router (offline commands)
                                                  ├ LLM routing (llm.ts) ─► FreeLLMAPI chain / Sarvam
                                                  ├ Policy gate (policy.ts + sensitive.ts)
                                                  ├ Tools (tools.ts) ────────────────────────────► observe / click / setValue / keys /
                                                  ├ Perception hub + Delta (perception.ts)  ◄───── typeText / scroll / focus / launch
                                                  └ Activity log, memory, reminders (store.ts)     wake word + stop word (System.Speech, on-device)
                                                                                                     toast notifications (UIA events)
```

## The loop
HEAR → UNDERSTAND (LLM proposes tool calls) → **VALIDATE + AUTHORIZE** (deterministic local policy) →
ACT (native helper) → **RE-OBSERVE** (fresh UIA snapshot) → **VERIFY** (Delta evidence attached to the tool
result) → NARRATE → RECOVER (bounded retries, loop detection, 12-step budget, global stop).

## Key guarantees
- **Model-independent safety:** the policy never consults the model. Providers can be swapped freely.
- **Same target for policy and executor:** element resolution is shared; the executor re-finds the element by
  UIA runtime id and refuses if its label or bounds changed (`TARGET_CHANGED`).
- **TOCTOU:** the active window is re-checked right before screen mutations; keys require the same focused control.
- **Approvals:** single-use, bound to signature + window + element; expire if anything else runs first.
- **Honest outcomes:** `verified` only with evidence; `unconfirmed` when it can't be checked; never "done" on a guess.

## Processes & windows
- Main window (frameless, tray-resident), companion pill (always-on-top status + STOP), tray, global hotkey
  (Ctrl+Shift+Space: talk, or stop while working), hands-free wake word, start-at-login (hidden).

## Data (all local, `%APPDATA%\assissbot`)
`settings.json`, `secrets.json` (DPAPI-encrypted), `activity.jsonl`, `memory.json`, `reminders.json`.
Notifications are kept in memory only.
