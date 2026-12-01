# IMPLEMENTATION_PLAN.md

## Done (desktop)
Engines (policy, delta, perception, router, providers + routing), verified agent harness, native UIA helper,
Electron shell (tray, companion, hotkey, start-at-login), hands-free voice (wake word, stop, follow-up, voice
approval), notifications, screen description, Voice Undo, activity log, memory manager, Provider Studio,
onboarding, installer.

## Next, in order
1. **Test pass** (see `docs/TEST_MATRIX.md` → Pending) on this PC with real voice, then fix what breaks.
2. **UI polish pass** (visual refinement of every screen, companion pill, motion).
3. **Teach Once:** record a demonstrated workflow as semantic steps (element labels, not coordinates),
   permission review, validated replay through the same policy gate.
4. **Camera document reading:** webcam capture → vision → reminders/tasks (Physical-to-Digital).
5. **Task recovery across restarts:** persist the active objective and resume after a crash/reboot.
6. **Trusted-human handoff:** share a redacted task summary with a chosen contact on request.
7. **Code signing** for the installer; auto-update.
8. Android: re-verify build after the package rename; device testing.
