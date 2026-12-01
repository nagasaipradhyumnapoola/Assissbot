# Security & privacy model

## Threats addressed
| Threat | Control |
|---|---|
| Model does something harmful (hallucination, prompt injection from screen/web/email text) | Deterministic policy decides every action; untrusted content rule in the prompt; consequential = confirm |
| Confused deputy: approved action runs on a different target | Approval bound to signature + window + element runtime id; single-use; expires if another action runs |
| Policy/executor disagreement on target | Shared resolver; executor re-verifies runtime id + label + bounds |
| Window switches between check and act | TOCTOU re-check of active window; focused-control check before keys |
| Arbitrary program execution | `open_app` accepts plain names only; helper launches only Start-menu apps or a fixed alias table; `open_url` https only |
| Data exfiltration through links | `open_url` opens freely only plain searches (URL built by Assissbot) and bare pages of everyday sites: exact host, www./m., or listed first-party subdomains; no query string, fragment, credentials, port or redirector path. User-content hosts (docs/sites/script.google.com, gist, forms) never qualify. Everything else needs confirmation; the card shows the host and the full URL |
| Help request sent to the wrong person / leaking details | The recipient comes only from Settings (the AI supplies only the problem text); the summary is redacted, names only the front app (nothing for private apps), and is a draft the user sends |
| Teach Once recording private data | Recording only on an explicit spoken request, announced; never keystrokes or password fields; private apps (judged by the field's own window, captured when focus enters it) and Assissbot itself skipped; values redacted |
| Prompt injection through recorded UI labels | Labels/values are sanitized (one line, no quotes/brackets, short) and replayed as a JSON data block marked as UI text; during a replay every tool except screen actions and app launches needs confirmation |
| Camera over-capture | One frame per request, camera on ~2 s, nothing saved; the model may use it on its own only after confirmation (or the setting) |
| Resumed task repeating a consequential step | Completed consequential steps are recorded as “do not repeat”; resume re-reads the screen first and every step is re-authorized (approvals never survive a restart) |
| Hidden "send" via keyboard | Key allowlist with normalized modifiers; `win+` combos, Enter/Space outside editors or verified browser chrome are consequential; newline in typed text is consequential |
| Spoofed "safe" UI (web page imitating the address bar) | Address-bar exception needs browser process + native class + element proven outside web content (fail closed) |
| Background audio approving actions | Voice approval needs "confirm <3-digit crypto code>", strict parse, wrong code cancels |
| Loops / runaway agents | Identical action > 3× blocked; 12-step budget; global stop (voice, hotkey, Esc, companion, tray) |
| Credential exposure | Passwords never read or typed; OTP/PIN/API-key patterns redacted from observations, logs, memory |
| Banking/payment/password data | Private apps never captured (screen, pictures, notifications content) |
| Policy fooled by redacted private-app titles | Private flag travels to the policy; any interaction in a private app (except leaving) is consequential |
| Memory poisoning (planted instructions persisting into future prompts) | Saving/forgetting memories needs confirmation of the exact key/value; memories injected as a delimited, capped data block, never the system prompt |
| Notification spoofing / leakage | Toasts only from the Windows shell host; spoken on-device only; sending to AI needs consent or setting |
| Screenshot leakage | Pictures only on consent (or setting), never of private apps, only the target window |
| Secret storage | Provider keys encrypted with DPAPI (`safeStorage`); masked in UI; dev keys only in gitignored file |
| Network surface | CSP on renderer; no navigation/new windows; only `media` permission granted |

## Autonomy levels
Guide (reads only; every action asks) · Assist (default; reversible steps run) · Delegate (supported tasks
end-to-end). Consequential actions confirm at **every** level.

## Not done
Installer code signing; formal penetration test; user studies with blind participants.
