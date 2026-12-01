# Test matrix

## Automated (desktop, vitest) — 25/25 passing
Delta engine (price increase with difference, duplicate suppression, dialogs/errors, minor-change counting,
moved elements, rupee parsing) · Authorization policy (consequential at all levels, send/pay/like via screen,
terminals & settings, Enter in chats/shops, allowlisted keys, spoof-proof address bar, newline typing,
open_app name validation, guide mode, approval binding, unknown tools, undo risk, screen pictures and
notifications consent) · Privacy (private apps, redaction) · Offline router (English/Hinglish, no hijacking)
· Voice approval (3-digit code, strict parse, wrong code).

## Live end-to-end
| Scenario | Result |
|---|---|
| App launch + onboarding via real UI | **Pass** |
| Open Calculator, verify window | **Pass** (later step blocked correctly by policy; defect fixed) |
| Open Notepad and type | **Fail → fixed**: early re-observe, ambiguous focus, slow model (all fixed, re-test pending) |
| Brave → X → 2nd post → like (with confirmation) | **Not completed** (runs interrupted; fixes applied; re-test pending) |
| Provider benchmark (FreeLLMAPI models, Sarvam tools) | **Pass** |
| Wake listener start/stop | **Pass** (smoke) |
| Installer build | **Pass** (install/uninstall not yet run) |

## Pending (the test pass)
Hands-free loop with a real voice · voice approval by code · notifications read-out · screen description ·
undo flows · reminders firing · start-with-Windows · installer install/uninstall · Accessibility mode with
Narrator running · multi-step web tasks · provider failover under load.
