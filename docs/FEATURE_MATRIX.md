# Feature register (desktop)

Status: **V** verified end-to-end · **B** built + unit-tested, not verified end-to-end · **P** partial · **—** not built

| # | Feature | Status | Where |
|---|---|---|---|
| 1 | Intent engine (objective understanding, clarify missing details) | B | agent.ts system prompt + loop |
| 2 | Universal app control | P (launch + verify V; click/type B) | tools.ts, helper |
| 3 | Smart accessibility mode | B | narration loop, earcons, spoken confirmations |
| 4 | Live screen intelligence (read, actions) | V (read) | perception.ts |
| 5 | Cross-app orchestration | B | agent loop, focus/open_app |
| 6 | Teach once, remember forever | B (“watch me” → semantic steps via UIA events; replay through the policy-gated loop) | helper Teach, teach.ts, Activity → Learned |
| 7 | Digital memory (inspect/delete/export) | B | store.ts, Activity → Memory |
| 8 | Notification intelligence | B | helper Toasts, notifications tool |
| 9 | Voice undo | B | tools.ts undo stack |
| 10 | Smart decision engine | P (via model reasoning only) | |
| 11 | Dynamic interface generation | — | |
| 12 | Context continuity (conversation history) | B | agent history |
| 13 | Proactive assistance | — | |
| 14 | Community skill network | — | |
| 15 | Real-world vision (camera) | B (“read this letter” → one webcam frame → vision; screen vision B) | read_document, lib/camera.ts |
| 16 | Offline deterministic intelligence | B (unit-tested) | router.ts |
| 17 | Natural multilingual voice | P (Sarvam STT/TTS API verified; in-app B) | useVoice, llm.ts |
| 18 | Trusted-human handoff | B (“I need help” → redacted email draft to the person set in Settings; user sends) | ask_for_help, Settings → Trusted person |
| 19 | Verified execution | V (open_app), B (others) | agent.ts reobserve |
| 20 | Personal autonomy levels | B | policy.ts, Settings |
| 21 | Delta engine | B (unit-tested) | delta.ts |
| 22 | Personal digital twin | P (explicit memory only) | |
| 23 | Digital guardian (price/error/dialog changes, consequential gate) | B | delta.ts, policy.ts |
| 24 | Physical-to-digital execution | P (camera reading lists dates/actions; the model can then set reminders) | read_document + set_reminder |
| 25 | Secure local credential management | B (provider keys only) | settings.ts DPAPI |
| 26 | Continuous task recovery | B (active task persisted; offered at startup; “continue” / “forget it”) | store.ts task, agent.ts resumePrompt |
| 27 | Accessible authentication (hand-off) | B (never types passwords; hands over) | policy, helper |
| 28 | Personalized voice interaction | B (language, speed, hands-free) | Settings |
| 29 | Explainable action history | B | Activity log |
| 30 | Contextual information retrieval | B (notifications, memory, screen) | tools |
