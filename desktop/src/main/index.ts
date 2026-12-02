import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, Notification, screen, shell, Tray } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AgentEvent, PlannerTask, Settings, TestResult } from '@shared/types'
import { agent, ping, pendingTaskAnnouncement } from './core/agent'
import { activity, memory, notifications, reminders, task } from './core/store'
import { describeStep, stepsNeedingOk, teach } from './core/teach'
import { setCameraCapturer } from './core/tools'
import { writeFileSync, mkdirSync } from 'node:fs'
import { isPrivate, redact } from './core/sensitive'
import { getSecret, getSettings, seedDevSecrets, setSecret, settingsView, updateSettings, type SecretName } from './core/settings'
import { chat, listModels, pcm16ToWav, ProviderError, synthesize, transcribe } from './core/llm'
import { perception } from './core/perception'
import { narrate } from './core/delta'
import { call, helperEvents, stopHelper } from './core/helper'
import { logs } from './core/logs'
import { personal, vaultCreateFolder, vaultDelete, vaultList, vaultRead, vaultRoot, vaultWrite } from './core/personal'
import { connectGoogle, createGoogleCalendarEvent, disconnectGoogle, syncGoogleCalendar, syncIcsCalendar } from './core/google'
import { sendEmailDirect, syncMail } from './core/mail'

// Allow isolated data directories for Playwright E2E and multi-profile runs.
if (process.env.ASSISSBOT_DATA_DIR?.trim()) {
  app.setPath('userData', process.env.ASSISSBOT_DATA_DIR.trim())
}

let main: BrowserWindow | null = null
let companion: BrowserWindow | null = null
let tray: Tray | null = null
let lastLanguage: string | null = null
let quitting = false

const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL
const isMac = process.platform === 'darwin'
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

function rightDockBounds(compact: boolean) {
  const { workArea } = screen.getPrimaryDisplay()
  const width = compact
    ? Math.min(460, Math.max(380, workArea.width - 24))
    : Math.min(820, Math.max(660, workArea.width - 48))
  const height = Math.max(580, workArea.height - 24)
  const x = Math.round(workArea.x + workArea.width - width - 12)
  const y = Math.round(workArea.y + 12)
  return { x, y, width, height }
}

function createMain() {
  const st = getSettings()
  const bounds = rightDockBounds(st.dockCompact)
  main = new BrowserWindow({
    ...bounds,
    minWidth: 420,
    minHeight: 540,
    show: false,
    backgroundColor: st.theme === 'light' ? '#ffffff' : '#000000',
    title: 'Assissbot',
    icon: iconPath(),
    alwaysOnTop: !!st.dockPinned,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? {} : { titleBarOverlay: { ...overlayColors(st.theme), height: 40 } }),
    webPreferences: { ...secureWebPrefs(), backgroundThrottling: false }
  })
  main.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) main?.show() })
  main.webContents.once('did-finish-load', () => {
    const text = pendingTaskAnnouncement()
    if (text) setTimeout(() => broadcast('narration', { text, important: true, local: true }), 2500)
  })
  main.on('close', (e) => {
    if (!quitting && !process.env.ASSISSBOT_E2E) { e.preventDefault(); main?.hide() }
  })
  main.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  main.webContents.on('will-navigate', (e) => e.preventDefault())
  main.webContents.session.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'))
  load(main)
}

function createCompanion() {
  const { workArea } = screen.getPrimaryDisplay()
  companion = new BrowserWindow({
    width: 420, height: 72, x: Math.round(workArea.x + workArea.width - 432), y: workArea.y + 12,
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, focusable: true,
    show: false, hasShadow: false, webPreferences: secureWebPrefs()
  })
  companion.setAlwaysOnTop(true, 'screen-saver')
  companion.setVisibleOnAllWorkspaces(true)
  load(companion, 'companion')
}

function speakNative(text: string): boolean {
  const clean = text.replace(/[*`#_]+/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').trim().slice(0, 900)
  if (!clean || process.env.ASSISSBOT_E2E) return false
  const rate = getSettings().speechRate || 1
  void call('speak', { text: clean, rate }).catch(() => undefined)
  return true
}

function broadcast(channel: string, payload: unknown) {
  let out = payload
  if (channel === 'narration' && payload && typeof payload === 'object' && 'text' in payload) {
    const n = payload as { text: string; important?: boolean; local?: boolean }
    const st = getSettings()
    if ((st.mode === 'accessibility' || st.voiceEngine === 'system' || n.local) && speakNative(n.text)) {
      out = { ...n, handledNatively: true }
    }
  }
  for (const w of [main, companion]) if (w && !w.isDestroyed()) w.webContents.send(channel, out)
}

// ── Camera (document reading) ────────────────────────────────────────────────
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
  if (e.type === 'phase') {
    const active = e.phase === 'executing' || e.phase === 'understanding' || e.phase === 'awaiting'
    if (active && !(main?.isVisible() && main.isFocused())) companion?.showInactive()
    if (e.phase === 'idle') setTimeout(() => { if (!agent.busy) companion?.hide() }, 2500)
  }
}

function showMain(startVoice = false) {
  if (!main || main.isDestroyed()) return
  if (main.isMinimized()) main.restore()
  main.show()
  main.focus()
  if (startVoice) main.webContents.send('voice:trigger')
}

let lastHotkeyStatus: { ok: boolean; hotkey: string; error?: string } = { ok: false, hotkey: '' }

function registerHotkey(): { ok: boolean; hotkey: string; error?: string } {
  globalShortcut.unregisterAll()
  const key = getSettings().hotkey.trim()
  if (!key) {
    lastHotkeyStatus = { ok: false, hotkey: '', error: 'No shortcut configured.' }
    return lastHotkeyStatus
  }
  try {
    const ok = globalShortcut.register(key, () => {
      if (agent.busy) { agent.stop(); return }
      showMain(true)
    })
    lastHotkeyStatus = ok
      ? { ok: true, hotkey: key }
      : { ok: false, hotkey: key, error: `"${key}" is reserved by another app or the OS. Try another combination.` }
  } catch {
    lastHotkeyStatus = { ok: false, hotkey: key, error: `"${key}" is not a valid shortcut format.` }
  }
  if (!lastHotkeyStatus.ok) logs.add('system', 'warn', lastHotkeyStatus.error ?? 'Shortcut registration failed')
  else logs.add('system', 'ok', `Global shortcut active: ${key}`)
  return lastHotkeyStatus
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }))
  tray.setToolTip('Assissbot')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Assissbot', click: () => showMain() },
    { label: 'Dock to right edge', click: () => { if (main) { main.setBounds(rightDockBounds(getSettings().dockCompact)); showMain() } } },
    { label: 'Talk', click: () => showMain(true) },
    { label: 'Stop current task', click: () => agent.stop() },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit() } }
  ]))
  tray.on('click', () => showMain())
}

// ── On-time Reminders & Calendar Meeting Alerts ──────────────────────────────
function fireAlert(title: string, body: string, channel: 'reminder:fired' | 'calendar:alert', payload: unknown) {
  try { new Notification({ title, body }).show() } catch { /* headless/Linux CI */ }
  logs.add(channel === 'reminder:fired' ? 'reminder' : 'calendar', 'ok', `${title}: ${body}`)
  broadcast(channel, payload)
  const st = getSettings()
  if (st.mode === 'accessibility' || st.handsFree || st.speakReplies) {
    broadcast('narration', { text: `${title}. ${body}`, important: true, local: true })
  }
}

let calendarTimer: NodeJS.Timeout | null = null
function startCalendarScheduler() {
  reminders.onFire = (r) => {
    fireAlert('Assissbot reminder', r.text, 'reminder:fired', r)
  }
  reminders.restore()

  const tick = () => {
    const now = Date.now()
    const leadMs = (getSettings().reminderLeadMinutes ?? 10) * 60_000
    for (const ev of personal.listEvents()) {
      const diff = ev.startAt - now
      if (!ev.remindedLead && leadMs > 0 && diff > 60_000 && diff <= leadMs) {
        personal.markEventReminded(ev.id, 'lead')
        const mins = Math.max(1, Math.round(diff / 60_000))
        fireAlert(`Meeting in ${mins} min`, `${ev.title}${ev.location ? ` · ${ev.location}` : ''}`, 'calendar:alert', { event: ev, kind: 'lead' })
      } else if (!ev.remindedStart && diff <= 60_000 && diff >= -120_000) {
        personal.markEventReminded(ev.id, 'start')
        fireAlert('Meeting starting now', `${ev.title}${ev.meetingLink ? ' · Meeting link ready' : ''}`, 'calendar:alert', { event: ev, kind: 'start' })
      }
    }
  }
  if (calendarTimer) clearInterval(calendarTimer)
  calendarTimer = setInterval(tick, 15_000)
  setTimeout(tick, 3000)

  // Periodic background sync when connected (every 10 min)
  setInterval(() => {
    const st = getSettings()
    if (st.googleConnected) void syncGoogleCalendar().catch((e) => logs.add('calendar', 'warn', 'Google Calendar sync failed', (e as Error).message))
    if (st.calendarIcsUrl) void syncIcsCalendar().catch((e) => logs.add('calendar', 'warn', 'iCal sync failed', (e as Error).message))
  }, 10 * 60_000)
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
  }, 250)
})

function startNarrationLoop() {
  if (narrationTimer) clearInterval(narrationTimer)
  if (process.env.ASSISSBOT_E2E) return
  narrationTimer = setInterval(async () => {
    if (getSettings().mode !== 'accessibility' || agent.busy) return
    try {
      const w = await perception.windowInfo()
      const key = `${w.hwnd}|${w.title}`
      const due = Date.now() - (perception.latest?.timestamp ?? 0) > 2500
      if (key !== lastWindowKey || due) {
        lastWindowKey = key
        await perception.refresh()
      }
    } catch { /* helper busy */ }
  }, 850)
}

// ── Hands-free: on-device wake word + spoken stop ──────────────────────────
let wakeActive = false
async function setHandsFree(on: boolean) {
  if (process.env.ASSISSBOT_E2E) return null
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
  main?.webContents.send('voice:trigger', { source: 'wake' })
  if (!(main?.isVisible() && main.isFocused())) companion?.showInactive()
})
helperEvents.on('stopWord', () => {
  if (!getSettings().handsFree) return
  agent.stop()
  void call('stopSpeak').catch(() => undefined)
  broadcast('voice:stop', null)
})
helperEvents.on('restarted', () => {
  if (wakeActive || getSettings().handsFree) void setHandsFree(true)
  void call('notificationsStart').catch(() => undefined)
})

helperEvents.on('notification', (n: { app?: string; text?: string }) => {
  const appName = String(n.app ?? 'An app').slice(0, 60)
  const raw = String(n.text ?? '')
  const priv = isPrivate(appName.toLowerCase().replace(/\s+/g, ''), appName) || /bank|upi|pay|wallet|password|otp/i.test(appName)
  const text = priv ? '' : redact(raw, { force: /otp|code|pin|verif/i.test(raw) }).slice(0, 300)
  notifications.add({ app: appName, text, at: Date.now(), private: priv })
  logs.add('system', 'info', `Notification from ${appName}`)
  const st = getSettings()
  if (st.mode === 'accessibility' && st.readNotifications && !agent.busy) {
    broadcast('narration', { text: priv || !text ? `Notification from ${appName}.` : `Notification from ${appName}: ${text}`, important: false, local: true })
  }
})

// ── IPC ─────────────────────────────────────────────────────────────────────
function registerIpc() {
  ipcMain.handle('agent:send', (_e, text: string) => { void agent.run(String(text).slice(0, 4000), emit) })
  ipcMain.handle('agent:approve', (_e, sig: string) => {
    activity.add({ kind: 'confirmation', summary: 'You approved the pending action.', outcome: 'approved' })
    logs.add('policy', 'ok', 'User approved pending action')
    void agent.run('Yes, I confirm. Go ahead with exactly that.', emit, new Set([String(sig)]))
  })
  ipcMain.handle('agent:deny', () => {
    activity.add({ kind: 'confirmation', summary: 'You declined the pending action.', outcome: 'denied' })
    logs.add('policy', 'warn', 'User declined pending action')
    void agent.run("No, don't do that.", emit)
  })
  ipcMain.handle('agent:stop', () => { void call('stopSpeak').catch(() => undefined); agent.stop() })
  ipcMain.handle('agent:reset', () => agent.reset())

  ipcMain.handle('settings:get', () => settingsView())
  ipcMain.handle('settings:update', (_e, patch: Partial<Settings>) => {
    const before = getSettings().hotkey
    updateSettings(patch)
    if (typeof patch.hotkey === 'string' && patch.hotkey !== before) registerHotkey()
    if (typeof patch.handsFree === 'boolean') void setHandsFree(patch.handsFree)
    if (typeof patch.startAtLogin === 'boolean' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: patch.startAtLogin, args: ['--hidden'] })
    if (typeof patch.dockPinned === 'boolean' && main) main.setAlwaysOnTop(patch.dockPinned)
    if (typeof patch.dockCompact === 'boolean' && main) main.setBounds(rightDockBounds(patch.dockCompact))
    if (patch.theme) {
      if (!isMac) { try { main?.setTitleBarOverlay({ ...overlayColors(patch.theme), height: 40 }) } catch { /* ignore */ } }
      broadcast('settings:changed', settingsView())
    }
    return settingsView()
  })
  ipcMain.handle('settings:setSecret', (_e, name: SecretName, value: string) => {
    setSecret(name, String(value))
    return settingsView()
  })

  ipcMain.handle('window:setCompact', (_e, compact: boolean) => {
    const view = updateSettings({ dockCompact: !!compact })
    if (main) main.setBounds(rightDockBounds(view.dockCompact))
    return settingsView()
  })
  ipcMain.handle('window:setPinned', (_e, pinned: boolean) => {
    const view = updateSettings({ dockPinned: !!pinned })
    if (main) main.setAlwaysOnTop(view.dockPinned)
    return settingsView()
  })
  ipcMain.handle('window:dockRight', () => {
    if (main) main.setBounds(rightDockBounds(getSettings().dockCompact))
    return true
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

  // ── Live Logs ────────────────────────────────────────────────────────────
  ipcMain.handle('logs:list', () => logs.recent())
  ipcMain.handle('logs:clear', () => { logs.clear(); return true })
  logs.on('log', (entry) => broadcast('logs:entry', entry))

  // ── Planner ──────────────────────────────────────────────────────────────
  ipcMain.handle('planner:list', () => personal.listTasks())
  ipcMain.handle('planner:add', (_e, input: { title: string; description?: string; status?: PlannerTask['status']; dueAt?: number; tags?: string[] }) => {
    const t = personal.addTask(input)
    if (t.dueAt && t.dueAt > Date.now()) {
      const leadMs = (getSettings().reminderLeadMinutes ?? 10) * 60_000
      const remindAt = Math.max(Date.now() + 2000, t.dueAt - leadMs)
      reminders.add(`Task due: ${t.title}`, remindAt)
    }
    logs.add('agent', 'ok', `Planner task added: ${t.title}`)
    return t
  })
  ipcMain.handle('planner:update', (_e, id: string, patch: Partial<PlannerTask>) => personal.updateTask(String(id), patch))
  ipcMain.handle('planner:delete', (_e, id: string) => personal.deleteTask(String(id)))

  // ── Reminders ────────────────────────────────────────────────────────────
  ipcMain.handle('reminders:list', () => reminders.list())
  ipcMain.handle('reminders:add', (_e, text: string, at: number) => {
    const r = reminders.add(String(text), Number(at))
    logs.add('reminder', 'info', `Scheduled reminder for ${new Date(r.at).toLocaleTimeString()}`, r.text)
    return r
  })
  ipcMain.handle('reminders:cancel', (_e, id: string) => reminders.cancel(String(id)))

  // ── Calendar & Google Integration ────────────────────────────────────────
  ipcMain.handle('calendar:list', () => personal.listEvents())
  ipcMain.handle('calendar:addLocal', async (_e, input: { title: string; startAt: number; endAt?: number; location?: string; meetingLink?: string; description?: string }) => {
    if (getSettings().googleConnected) {
      try {
        return await createGoogleCalendarEvent(input)
      } catch (err) {
        logs.add('calendar', 'warn', 'Google Calendar create failed, saved locally', (err as Error).message)
      }
    }
    const ev = personal.addLocalEvent(input)
    logs.add('calendar', 'ok', `Scheduled meeting: ${ev.title}`)
    return ev
  })
  ipcMain.handle('calendar:delete', (_e, id: string) => personal.deleteEvent(String(id)))
  ipcMain.handle('calendar:sync', async () => {
    const st = getSettings()
    if (st.googleConnected) await syncGoogleCalendar()
    if (st.calendarIcsUrl) await syncIcsCalendar()
    return personal.listEvents()
  })
  ipcMain.handle('google:connect', async () => {
    const r = await connectGoogle()
    broadcast('settings:changed', settingsView())
    if (r.ok) await syncGoogleCalendar().catch(() => undefined)
    return r
  })
  ipcMain.handle('google:disconnect', () => {
    disconnectGoogle()
    broadcast('settings:changed', settingsView())
    return settingsView()
  })

  // ── Mail ─────────────────────────────────────────────────────────────────
  ipcMain.handle('mail:list', () => personal.listMail())
  ipcMain.handle('mail:sync', async () => syncMail(15))
  ipcMain.handle('mail:send', async (_e, to: string, subject: string, body: string) => {
    await sendEmailDirect(String(to), String(subject), String(body))
    return true
  })
  ipcMain.handle('mail:addExtracted', (_e, kind: 'task' | 'meeting', payload: { title: string; at?: number; meetingLink?: string }) => {
    if (kind === 'task') {
      return personal.addTask({ title: payload.title, dueAt: payload.at, tags: ['Mail'], source: 'mail' })
    }
    return personal.addLocalEvent({ title: payload.title, startAt: payload.at ?? Date.now() + 3600_000, meetingLink: payload.meetingLink })
  })

  // ── Personal Vault ───────────────────────────────────────────────────────
  ipcMain.handle('vault:root', () => vaultRoot())
  ipcMain.handle('vault:list', (_e, relDir = '') => vaultList(String(relDir)))
  ipcMain.handle('vault:createFolder', (_e, relPath: string) => vaultCreateFolder(String(relPath)))
  ipcMain.handle('vault:read', (_e, relPath: string) => vaultRead(String(relPath)))
  ipcMain.handle('vault:write', (_e, relPath: string, content: string) => vaultWrite(String(relPath), String(content)))
  ipcMain.handle('vault:delete', (_e, relPath: string) => vaultDelete(String(relPath)))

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
      return { ok: true, text: r.text, language: r.culture, engine: isMac ? 'macOS speech' : 'Windows offline speech' }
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
  ipcMain.handle('voice:speakNative', (_e, text: string) => speakNative(String(text)))
  ipcMain.handle('voice:stopNative', () => { if (!process.env.ASSISSBOT_E2E) void call('stopSpeak').catch(() => undefined); return true })

  ipcMain.handle('hotkey:status', () => lastHotkeyStatus)
  ipcMain.handle('app:status', async () => ({ helper: await ping(), platform: process.platform, version: app.getVersion(), wake: wakeActive }))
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
    if (!process.env.ASSISSBOT_E2E) createTray()
    registerHotkey()
    startCalendarScheduler()
    startNarrationLoop()
    logs.add('system', 'ok', `Assissbot started on ${process.platform}`, `userData: ${app.getPath('userData')}`)
    if (getSettings().handsFree) void setHandsFree(true)
    if (!process.env.ASSISSBOT_E2E) void call('notificationsStart').catch(() => undefined)
    if (app.isPackaged && !process.env.ASSISSBOT_E2E) {
      app.setLoginItemSettings({ openAtLogin: getSettings().startAtLogin, args: ['--hidden'] })
    }
  })
  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => { globalShortcut.unregisterAll(); stopHelper() })
  app.on('window-all-closed', () => { if (process.env.ASSISSBOT_E2E) app.quit() })
}

export { ProviderError }
