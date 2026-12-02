import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, shell, Tray } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AgentEvent, Settings, TestResult } from '@shared/types'
import { agent, ping, pendingTaskAnnouncement } from './core/agent'
import { activity, memory, notifications, reminders, task } from './core/store'
import { describeStep, stepsNeedingOk, teach } from './core/teach'
import { setCameraCapturer } from './core/tools'
import { writeFileSync, mkdirSync } from 'node:fs'
import { isPrivate, redact } from './core/sensitive'
import { getSecret, getSettings, seedDevSecrets, setSecret, settingsView, updateSettings } from './core/settings'
import { chat, listModels, pcm16ToWav, ProviderError, synthesize, transcribe } from './core/llm'
import { perception } from './core/perception'
import { narrate } from './core/delta'
import { call, helperEvents, stopHelper } from './core/helper'

let main: BrowserWindow | null = null
let companion: BrowserWindow | null = null
let tray: Tray | null = null
let lastLanguage: string | null = null
let quitting = false

const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL
const iconPath = () => join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'icon.png')

function load(win: BrowserWindow, hash = '') {
  if (isDev) win.loadURL(`${process.env.ELECTRON_RENDERER_URL}${hash ? `#${hash}` : ''}`)
  else win.loadFile(join(__dirname, '../renderer/index.html'), { hash })
}

function secureWebPrefs() {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    spellcheck: false
  }
}

function overlayColors(theme: Settings['theme']) {
  if (theme === 'light') return { color: '#00000000', symbolColor: '#52525b' }
  if (theme === 'contrast') return { color: '#00000000', symbolColor: '#ffffff' }
  return { color: '#00000000', symbolColor: '#a1a1aa' }
}

function createMain() {
  const theme = getSettings().theme
  main = new BrowserWindow({
    width: 460, height: 780, minWidth: 380, minHeight: 560,
    show: false, backgroundColor: theme === 'light' ? '#ffffff' : '#050506', title: 'Assissbot', icon: iconPath(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...overlayColors(theme), height: 40 },
    webPreferences: { ...secureWebPrefs(), backgroundThrottling: false } // keeps listening while hidden
  })
  // Started at sign-in: stay hidden in the tray, already listening.
  main.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) main?.show() })
  // Task recovery: after a crash, restart or reboot, offer to pick the unfinished task back up.
  main.webContents.once('did-finish-load', () => {
    const text = pendingTaskAnnouncement()
    if (text) setTimeout(() => broadcast('narration', { text, important: true, local: true }), 2500)
  })
  main.on('close', (e) => {
    if (!quitting) { e.preventDefault(); main?.hide() } // keep running in the tray
  })
  // Never let the UI navigate or open windows on its own.
  main.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  main.webContents.on('will-navigate', (e) => e.preventDefault())
  // Microphone only; every other permission is denied.
  main.webContents.session.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'))
  load(main)
}

function createCompanion() {
  const { workArea } = screen.getPrimaryDisplay()
  companion = new BrowserWindow({
    width: 420, height: 72, x: Math.round(workArea.x + workArea.width / 2 - 210), y: workArea.y + 10,
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, focusable: true,
    show: false, hasShadow: false, webPreferences: secureWebPrefs()
  })
  companion.setAlwaysOnTop(true, 'screen-saver')
  companion.setVisibleOnAllWorkspaces(true)
  load(companion, 'companion')
}

function broadcast(channel: string, payload: unknown) {
  for (const w of [main, companion]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload)
}

// ── Camera (document reading): the renderer owns getUserMedia; main asks it for one frame ──
const cameraWaiters = new Map<string, { resolve: (b: Buffer) => void; reject: (e: Error) => void }>()
setCameraCapturer(async () => {
  if (!main || main.isDestroyed()) throw new Error('the app window is closed')
  broadcast('narration', { text: 'Hold the page about a forearm away from the camera, text facing it. Taking the picture in 3 seconds.', important: true, local: true })
  await new Promise((r) => setTimeout(r, 3500))
  const id = randomUUID()
  return await new Promise<Buffer>((resolve, reject) => {
    const t = setTimeout(() => { cameraWaiters.delete(id); reject(new Error('the camera did not respond')) }, 15_000)
    cameraWaiters.set(id, { resolve: (b) => { clearTimeout(t); resolve(b) }, reject: (e) => { clearTimeout(t); reject(e) } })
    main!.webContents.send('camera:capture', id)
  })
})

function emit(e: AgentEvent) {
  broadcast('agent:event', e)
  // The companion pill appears whenever Assissbot is working and its main window isn't in front.
  if (e.type === 'phase') {
    const active = e.phase === 'executing' || e.phase === 'understanding' || e.phase === 'awaiting'
    if (active && !(main?.isVisible() && main.isFocused())) companion?.showInactive()
    if (e.phase === 'idle') setTimeout(() => { if (!agent.busy) companion?.hide() }, 2500)
  }
}

function showMain(startVoice = false) {
  if (!main) return
  main.show()
  main.focus()
  if (startVoice) main.webContents.send('voice:trigger')
}

function registerHotkey() {
  globalShortcut.unregisterAll()
  const key = getSettings().hotkey || 'Control+Shift+Space'
  try {
    globalShortcut.register(key, () => {
      if (agent.busy) { agent.stop(); return } // the hotkey doubles as a global STOP
      showMain(true)
    })
  } catch { /* invalid accelerator — keep the app usable */ }
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }))
  tray.setToolTip('Assissbot')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Assissbot', click: () => showMain() },
    { label: 'Talk', click: () => showMain(true) },
    { label: 'Stop current task', click: () => agent.stop() },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit() } }
  ]))
  tray.on('click', () => showMain())
}

// ── Accessibility Mode: spoken Delta announcements ───────────────────────────
let narrationTimer: NodeJS.Timeout | null = null
let pendingChanges: import('@shared/types').Change[] = []
let flushTimer: NodeJS.Timeout | null = null
let lastWindowKey = ''

perception.on('delta', (d: import('@shared/types').ScreenDelta) => {
  const st = getSettings()
  if (st.mode !== 'accessibility' || agent.busy) return
  const kept = d.changes.filter((c) =>
    st.narration === 'essential' ? c.importance === 'high'
      : st.narration === 'detailed' || st.narration === 'complete' ? true
        : c.importance !== 'low')
  if (!kept.length) return
  pendingChanges.push(...kept)
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = setTimeout(() => {
    const max = { essential: 2, balanced: 3, detailed: 5, complete: 12 }[st.narration]
    const text = narrate({ fromVersion: 0, toVersion: 0, process: '', changes: pendingChanges }, max)
    pendingChanges = []
    broadcast('narration', { text, important: kept.some((c) => c.importance === 'high') })
  }, 700)
})

function startNarrationLoop() {
  if (narrationTimer) clearInterval(narrationTimer)
  narrationTimer = setInterval(async () => {
    if (getSettings().mode !== 'accessibility' || agent.busy) return
    try {
      const w = await perception.windowInfo()
      const key = `${w.hwnd}|${w.title}`
      const due = Date.now() - (perception.latest?.timestamp ?? 0) > 4000
      if (key !== lastWindowKey || due) {
        lastWindowKey = key
        await perception.refresh()
      }
    } catch { /* helper busy; next tick */ }
  }, 1500)
}

// ── Hands-free: on-device wake word + spoken stop ──────────────────────────
let wakeActive = false
async function setHandsFree(on: boolean) {
  try {
    if (on) { const r = await call<{ culture: string }>('wakeStart', {}, 20_000); wakeActive = true; return r }
    await call('wakeStop'); wakeActive = false
  } catch (e) {
    wakeActive = false
    broadcast('agent:event', { type: 'error', message: `Hands-free listening is unavailable: ${(e as Error).message}` } satisfies AgentEvent)
  }
  return null
}

helperEvents.on('wake', () => {
  if (!getSettings().handsFree) return
  // Listen without needing the window: the renderer runs even when hidden.
  main?.webContents.send('voice:trigger', { source: 'wake' })
  if (!(main?.isVisible() && main.isFocused())) companion?.showInactive()
})
helperEvents.on('stopWord', () => {
  if (!getSettings().handsFree) return
  agent.stop()
  broadcast('voice:stop', null)
})
helperEvents.on('restarted', () => {
  if (wakeActive || getSettings().handsFree) void setHandsFree(true)
  void call('notificationsStart').catch(() => undefined)
})

helperEvents.on('notification', (n: { app?: string; text?: string }) => {
  const app = String(n.app ?? 'An app').slice(0, 60)
  const raw = String(n.text ?? '')
  // Banking / payment / password apps: announce the arrival only, never the content.
  const priv = isPrivate(app.toLowerCase().replace(/\s+/g, ''), app) || /bank|upi|pay|wallet|password|otp/i.test(app)
  const text = priv ? '' : redact(raw, { force: /otp|code|pin|verif/i.test(raw) }).slice(0, 300)
  notifications.add({ app, text, at: Date.now(), private: priv })
  const st = getSettings()
  if (st.mode === 'accessibility' && st.readNotifications && !agent.busy) {
    // Spoken with the on-device Windows voice only — notification text never goes to cloud TTS.
    broadcast('narration', { text: priv || !text ? `Notification from ${app}.` : `Notification from ${app}: ${text}`, important: false, local: true })
  }
})

// ── IPC ─────────────────────────────────────────────────────────────────────
function registerIpc() {
  ipcMain.handle('agent:send', (_e, text: string) => { void agent.run(String(text).slice(0, 4000), emit) })
  ipcMain.handle('agent:approve', (_e, sig: string) => {
    activity.add({ kind: 'confirmation', summary: 'You approved the pending action.', outcome: 'approved' })
    void agent.run('Yes, I confirm. Go ahead with exactly that.', emit, new Set([String(sig)]))
  })
  ipcMain.handle('agent:deny', () => {
    activity.add({ kind: 'confirmation', summary: 'You declined the pending action.', outcome: 'denied' })
    void agent.run("No, don't do that.", emit)
  })
  ipcMain.handle('agent:stop', () => agent.stop())
  ipcMain.handle('agent:reset', () => agent.reset())

  ipcMain.handle('settings:get', () => settingsView())
  ipcMain.handle('settings:update', (_e, patch: Partial<Settings>) => {
    const before = getSettings().hotkey
    updateSettings(patch)
    if (patch.hotkey && patch.hotkey !== before) registerHotkey()
    if (typeof patch.handsFree === 'boolean') void setHandsFree(patch.handsFree)
    if (typeof patch.startAtLogin === 'boolean' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: patch.startAtLogin, args: ['--hidden'] })
    if (patch.theme) {
      try { main?.setTitleBarOverlay({ ...overlayColors(patch.theme), height: 40 }) } catch { /* unsupported platform */ }
      broadcast('settings:changed', settingsView())
    }
    return settingsView()
  })
  ipcMain.handle('settings:setSecret', (_e, name: 'freeLlmKey' | 'sarvamKey', value: string) => {
    setSecret(name, String(value))
    return settingsView()
  })

  ipcMain.handle('provider:test', async (_e, provider: 'freellm' | 'sarvam'): Promise<TestResult> => {
    try {
      if (provider === 'freellm') {
        const t0 = Date.now()
        const models = await listModels()
        const r = await chat([{ role: 'user', content: 'Reply with exactly: OK' }], [], undefined, 'freellm')
        if (!r.text) return { ok: false, reason: 'Reached the gateway, but the model returned no text.' }
        return { ok: true, detail: `${models.length} models · replied via ${r.model ?? 'auto'} in ${Date.now() - t0} ms` }
      }
      if (!getSecret('sarvamKey')) return { ok: false, reason: 'No Sarvam key set.' }
      const t0 = Date.now()
      const wav = await synthesize('Assissbot test', 'en-IN')
      const tts = Date.now() - t0
      const t1 = Date.now()
      const r = await chat([{ role: 'user', content: 'Say OK' }], [], undefined, 'sarvam')
      return { ok: true, detail: `Voice ✓ ${tts} ms (${Math.round(wav.length / 1024)} KB) · Reasoning ✓ ${Date.now() - t1} ms${r.text ? '' : ' (no text)'}` }
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  })
  ipcMain.handle('provider:models', async () => { try { return await listModels() } catch { return [] } })

  ipcMain.handle('camera:frame', (_e, id: string, dataUrl: string | null, error?: string) => {
    const p = cameraWaiters.get(String(id))
    if (!p) return false
    cameraWaiters.delete(String(id))
    const m = typeof dataUrl === 'string' ? dataUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/) : null
    if (m && m[1].length < 12_000_000) p.resolve(Buffer.from(m[1], 'base64'))
    else p.reject(new Error(error ? String(error).slice(0, 200) : 'no picture'))
    return true
  })
  ipcMain.handle('task:get', () => {
    const t = task.get()
    return t ? { goal: t.goal, steps: t.steps.length, state: t.state, updatedAt: t.updatedAt } : null
  })
  ipcMain.handle('workflows:list', () => teach.list().map((w) => ({ id: w.id, name: w.name, createdAt: w.createdAt, steps: w.steps.map(describeStep), asks: stepsNeedingOk(w) })))
  ipcMain.handle('workflows:delete', (_e, id: string) => { teach.remove(String(id)); return true })
  ipcMain.handle('memory:list', () => Object.entries(memory.all()).map(([key, v]) => ({ key, value: v.value, at: v.at })))
  ipcMain.handle('memory:forget', (_e, key: string) => { memory.forget(String(key)); return true })
  ipcMain.handle('memory:export', () => {
    const dir = join(app.getPath('documents'), 'Assissbot')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `assissbot-memory-${new Date().toISOString().slice(0, 10)}.json`)
    writeFileSync(file, JSON.stringify(memory.all(), null, 2))
    shell.showItemInFolder(file)
    return file
  })
  ipcMain.handle('activity:list', () => activity.recent(300))
  ipcMain.handle('activity:clear', () => activity.clear())
  activity.on('entry', (e) => broadcast('activity:entry', e))

  // ── Voice ────────────────────────────────────────────────────────────────
  ipcMain.handle('voice:transcribe', async (_e, pcm: ArrayBuffer, rate: number) => {
    const st = getSettings()
    if (st.voiceEngine === 'system' || !getSecret('sarvamKey')) return { ok: false, reason: 'cloud-unavailable' }
    try {
      const t = await transcribe(pcm16ToWav(Buffer.from(pcm), rate), st.voiceLanguage)
      if (t.language) lastLanguage = t.language
      return { ok: true, text: t.text, language: t.language, engine: 'Sarvam Saaras' }
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  })
  ipcMain.handle('voice:dictate', async () => {
    try {
      const lang = getSettings().voiceLanguage
      const r = await call<{ text: string; culture: string }>('dictate', { culture: lang === 'auto' ? 'en-US' : lang, timeoutMs: 9000 }, 15000)
      return { ok: true, text: r.text, language: r.culture, engine: 'Windows offline speech' }
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  })
  ipcMain.handle('voice:speak', async (_e, text: string) => {
    const st = getSettings()
    if (st.voiceEngine === 'system' || !getSecret('sarvamKey')) return null
    const lang = lastLanguage ?? (st.voiceLanguage !== 'auto' ? st.voiceLanguage : 'en-IN')
    try { return await synthesize(String(text), lang) } catch { return null }
  })

  ipcMain.handle('app:status', async () => ({ helper: await ping(), platform: process.platform, version: app.getVersion(), wake: wakeActive }))
  // Renderer reports listening/speaking so the companion pill can show it while the window is hidden.
  ipcMain.handle('voice:state', (_e, state: string) => {
    for (const w of [companion]) if (w && !w.isDestroyed()) w.webContents.send('voice:state', state)
    if (state === 'listening' && !(main?.isVisible() && main.isFocused())) companion?.showInactive()
  })
  ipcMain.handle('app:openMain', () => showMain())
  ipcMain.handle('app:hideCompanion', () => companion?.hide())
}

// ── Lifecycle ───────────────────────────────────────────────────────────────
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => showMain())
  app.whenReady().then(() => {
    app.setAppUserModelId('com.assissbot.desktop')
    seedDevSecrets(app.getAppPath())
    registerIpc()
    createMain()
    createCompanion()
    createTray()
    registerHotkey()
    reminders.restore()
    startNarrationLoop()
    if (getSettings().handsFree) void setHandsFree(true)
    void call('notificationsStart').catch(() => undefined)
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: getSettings().startAtLogin, args: ['--hidden'] })
  })
  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => { globalShortcut.unregisterAll(); stopHelper() })
  app.on('window-all-closed', () => { /* stay in tray */ })
}

export { ProviderError }
