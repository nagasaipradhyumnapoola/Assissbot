# IMPLEMENTATION_PLAN.md

## Done (desktop)
Engines (policy, delta, perception, router, providers + routing), verified agent harness, native UIA helper,
Electron shell (tray, companion, hotkey, start-at-login), hands-free voice (wake word, stop, follow-up, voice
approval), notifications, screen description, Voice Undo, activity log, memory manager, Provider Studio,
onboarding, installer.

Also built (not yet verified end-to-end): Teach Once, camera document reading, task recovery across
restarts, trusted-person handoff, home-screen polish.

## Next, in order
1. **Test pass** (see `docs/TEST_MATRIX.md` → Pending) on this PC with real voice, then fix what breaks.
2. Further UI polish (companion pill, motion) after the test pass shows what matters.
3. **Code signing** for the installer; auto-update.
4. Android: device testing.
