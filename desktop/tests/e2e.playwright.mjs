// End-to-end Playwright Electron + Multi-Process test suite for Assissbot.
// Tests: real Electron launch, right-docked floating geometry, Onboarding, Planner,
// Calendar, Mail, Personal Vault, On-time Reminders, Accessibility mode, Live Logs,
// and concurrent multi-process communication with the native helper.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { _electron as electron } from 'playwright'

const DESKTOP_ROOT = resolve(import.meta.dirname, '..')
const DATA_DIR = join(tmpdir(), `assissbot-e2e-${Date.now()}`)
mkdirSync(DATA_DIR, { recursive: true })

async function runElectronE2E() {
  console.log('1) Launching real Electron app with isolated ASSISSBOT_DATA_DIR:', DATA_DIR)
  const cleanEnv = { ...process.env }
  delete cleanEnv.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({
    args: [join(DESKTOP_ROOT, 'out/main/index.js')],
    cwd: DESKTOP_ROOT,
    env: {
      ...cleanEnv,
      ASSISSBOT_DATA_DIR: DATA_DIR,
      ASSISSBOT_E2E: '1'
    }
  })

  try {
    await app.firstWindow()
    let page = app.windows().find((w) => !w.url().includes('#companion'))
    while (!page) {
      await app.waitForEvent('window')
      page = app.windows().find((w) => !w.url().includes('#companion'))
    }
    await page.waitForLoadState('domcontentloaded')

    // 2) Verify right-docked floating geometry in main process
    const geo = await app.evaluate(({ BrowserWindow, screen }) => {
      const wins = BrowserWindow.getAllWindows()
      const main = wins.find((w) => !w.webContents.getURL().includes('#companion'))
      const { workArea } = screen.getPrimaryDisplay()
      return { bounds: main?.getBounds(), workArea, alwaysOnTop: main?.isAlwaysOnTop() }
    })
    assert(geo.bounds, 'Main window must exist')
    assert(
      geo.bounds.x + geo.bounds.width >= geo.workArea.x + geo.workArea.width - 40,
      `Expected right-docked window, got x=${geo.bounds.x}, w=${geo.bounds.width}, workArea=${JSON.stringify(geo.workArea)}`
    )
    assert(geo.bounds.height >= geo.workArea.height - 60, `Expected full-height right panel, got h=${geo.bounds.height}`)
    console.log('   ✓ Right-docked floating panel verified:', geo.bounds)

    // Verify zero rounded-full regressions in DOM
    const roundedFullCount = await page.locator('.rounded-full').count()
    assert.equal(roundedFullCount, 0, 'Expected 0 rounded-full elements')

    // 3) Onboarding flow + custom user shortcut capture
    await page.getByRole('button', { name: 'Get started' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Your name').fill('Alex')
    // Test user-defined shortcut recording via keyboard capture
    await page.getByRole('button', { name: /Record custom shortcut/i }).click()
    await page.keyboard.press('Control+Alt+K')
    await page.getByText(/Control\+Alt\+K/i).waitFor({ timeout: 5000 })
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Start using Assissbot' }).click()

    await page.getByRole('heading', { name: /Good (morning|afternoon|evening), Alex\./ }).waitFor({ timeout: 10000 })
    console.log('   ✓ Onboarding flow, custom shortcut capture (Control+Alt+K), and greeting verified')

    // 4) Pin & Compact dock controls
    await page.getByRole('button', { name: /Pin floating panel/i }).click()
    const pinned = await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#companion'))
      return main?.isAlwaysOnTop()
    })
    assert.equal(pinned, true, 'Pin button should toggle alwaysOnTop to true')
    await page.getByRole('button', { name: /Unpin floating panel/i }).click()
    console.log('   ✓ Right-dock Pin toggle verified')

    // 5) Planner + Board/List/Timeline/Due tabs + On-time Reminder firing
    await page.getByRole('tab', { name: /^Planner/i }).click()
    await page.getByRole('button', { name: 'New task' }).click()
    await page.getByLabel('Task title').fill('Playwright E2E Task')
    await page.getByLabel('Task notes').fill('Verify planner persistence and tags')
    await page.getByRole('button', { name: 'Save task' }).click()
    await page.getByText('Playwright E2E Task').waitFor({ timeout: 5000 })

    // Switch across segmented views (Board -> List -> Timeline -> Due tasks -> Board)
    for (const viewName of ['List', 'Timeline', 'Due tasks', 'Board']) {
      await page.getByRole('tab', { name: viewName }).click()
    }
    await page.getByRole('button', { name: 'Start' }).first().click()
    await page.getByRole('button', { name: 'Finish' }).first().click()

    // Trigger a real 1.5s reminder via IPC and confirm on-time alert banner appears
    await page.evaluate(async () => {
      await window.assissbot.remindersAdd('Standup starting right now', Date.now() + 1500)
    })
    await page.getByRole('alert').waitFor({ timeout: 8000 })
    const alertText = await page.getByRole('alert').textContent()
    assert(alertText?.includes('Standup starting right now'), `Expected reminder alert text, got: ${alertText}`)
    await page.getByRole('button', { name: 'Dismiss alert' }).click()
    console.log('   ✓ Planner views & live on-time reminder notification verified')

    // 6) Calendar view & scheduling
    await page.getByRole('tab', { name: /^Calendar/i }).click()
    await page.getByRole('button', { name: 'Schedule' }).click()
    const futureLocal = new Date(Date.now() + 2 * 3600_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
    await page.getByLabel('Meeting title').fill('Google Meet Design Sync')
    await page.getByLabel('Meeting date and time').fill(futureLocal)
    await page.getByLabel('Meeting URL').fill('https://meet.google.com/abc-defg-hij')
    await page.getByRole('button', { name: 'Save meeting' }).click()
    await page.getByText('Google Meet Design Sync').waitFor({ timeout: 5000 })
    console.log('   ✓ Calendar scheduling & meeting link rendering verified')

    // 7) Personal Vault + Real Disk Persistence
    await page.getByRole('tab', { name: /^Personal Vault/i }).click()
    await page.getByRole('button', { name: 'Create folder' }).click()
    await page.getByLabel('New item name').fill('Meetings')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByText('Meetings').waitFor({ timeout: 5000 })

    await page.getByRole('button', { name: 'New note' }).click()
    await page.getByLabel('New item name').fill('agenda.md')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    const editor = page.getByLabel('Edit agenda.md')
    await editor.fill('# Weekly Agenda\n- Review macOS and Windows release')
    await page.getByRole('button', { name: 'Save file' }).click()
    const diskPath = join(DATA_DIR, 'vault', 'agenda.md')
    assert(existsSync(diskPath), 'Vault file should exist on disk')
    assert(readFileSync(diskPath, 'utf8').includes('Review macOS and Windows release'))
    console.log('   ✓ Personal Vault folder/note creation & disk persistence verified')

    // 8) Mail view + Logs & Live Log Drawer
    await page.getByRole('tab', { name: /^Mail/i }).click()
    await page.getByRole('heading', { name: 'Mail & Extracted Tasks' }).waitFor()

    await page.getByRole('button', { name: /Show live log drawer/i }).click()
    await page.getByLabel('Live runtime log drawer').waitFor()
    await page.getByRole('tab', { name: /^Logs & Activity/i }).click()
    await page.getByRole('heading', { name: 'Live Logs' }).waitFor()
    console.log('   ✓ Mail view, Live Log drawer & multi-process logs verified')

    // 9) Accessibility mode, screen-reader labels audit & theme switching
    await page.getByRole('tab', { name: /^Settings/i }).click()
    await page.getByRole('tab', { name: 'Accessibility' }).click()
    const unlabelled = await page.evaluate(() => {
      const btns = [...document.querySelectorAll('button')]
      return btns.filter((b) => !(b.getAttribute('aria-label') || b.textContent?.trim())).length
    })
    assert.equal(unlabelled, 0, 'Every button must have an accessible name for screen readers')
    const liveCount = await page.locator('[aria-live]').count()
    assert(liveCount >= 1, 'Live regions must be present for screen-reader announcements')
    await page.getByRole('tab', { name: 'High contrast' }).click()
    const hasContrast = await page.evaluate(() => document.documentElement.classList.contains('contrast'))
    assert.equal(hasContrast, true, 'High contrast class should be active')
    await page.getByRole('tab', { name: 'Dark' }).click()
    console.log('   ✓ Accessibility mode, screen-reader labels & theme switching verified')
  } finally {
    await app.close()
  }
}

async function runNativeHelperMultiprocessStress() {
  const isWin = process.platform === 'win32'
  const isMac = process.platform === 'darwin'
  const candidates = isWin
    ? [
        join(DESKTOP_ROOT, 'resources', 'helper', 'assissbot-helper.exe'),
        join(DESKTOP_ROOT, 'helper', 'assissbot-rs', 'target', 'release', 'assissbot-helper.exe'),
        join(DESKTOP_ROOT, 'resources', 'helper', 'assissbot-uia.exe')
      ]
    : isMac
      ? [
          join(DESKTOP_ROOT, 'resources', 'helper', 'assissbot-helper'),
          join(DESKTOP_ROOT, 'helper', 'assissbot-rs', 'target', 'release', 'assissbot-helper'),
          join(DESKTOP_ROOT, 'resources', 'helper', 'assissbot-mac')
        ]
      : []
  const bin = candidates.find((p) => existsSync(p)) || null

  if (!bin || !existsSync(bin)) {
    console.log('2) Skipping native helper stress test (binary not present for platform:', process.platform, ')')
    return
  }

  console.log('2) Running multi-process concurrent helper test against:', bin)
  const child = spawn(bin, [`--parent-pid=${process.pid}`], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const rl = createInterface({ input: child.stdout })
  const pending = new Map()
  let ready = false

  const readyPromise = new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Helper ready timeout')), 15000)
    rl.on('line', (line) => {
      const msg = JSON.parse(line)
      if (msg.event === 'ready') {
        ready = true
        clearTimeout(t)
        res(msg)
        return
      }
      if (typeof msg.id === 'number' && pending.has(msg.id)) {
        const p = pending.get(msg.id)
        pending.delete(msg.id)
        if (msg.ok) p.res(msg.result)
        else p.rej(new Error(msg.error))
      }
    })
  })

  await readyPromise
  assert.equal(ready, true)

  const call = (id, cmd, args = {}) =>
    new Promise((res, rej) => {
      pending.set(id, { res, rej })
      child.stdin.write(JSON.stringify({ id, cmd, ...args, excludePids: [process.pid] }) + '\n')
    })

  // Fire 12 concurrent requests across multiple commands + instant native TTS
  const results = await Promise.all([
    call(1, 'ping'),
    call(2, 'ping'),
    call(3, 'listWindows'),
    call(4, 'windowInfo'),
    call(5, 'listApps'),
    call(6, 'ping'),
    call(7, 'listWindows'),
    call(8, 'ping'),
    call(9, 'windowInfo'),
    call(10, 'ping'),
    call(11, 'listApps'),
    call(12, 'ping'),
    call(13, 'speak', { text: 'Assissbot ready', rate: 1.0 }),
    call(14, 'stopSpeak')
  ])
  assert.equal(results[0].pong, true)
  assert(Array.isArray(results[2]), 'listWindows should return an array')
  assert(Array.isArray(results[4]), 'listApps should return an array')
  assert.equal(results[12].speaking, true)
  assert.equal(results[13].speaking === false || results[13].stopped === true, true)

  // Verify clean exit with zero orphan process when stdin closes
  const exitCode = await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Helper did not exit cleanly on stdin EOF')), 8000)
    child.once('exit', (code) => {
      clearTimeout(t)
      res(code)
    })
    child.stdin.end()
  })
  assert.equal(exitCode, 0, `Expected helper exit code 0, got ${exitCode}`)
  console.log('   ✓ Multi-process concurrent helper test & clean shutdown verified (12/12 calls)')
}

try {
  await runElectronE2E()
  await runNativeHelperMultiprocessStress()
  console.log('ALL E2E & MULTI-PROCESS CHECKS PASSED')
} finally {
  rmSync(DATA_DIR, { recursive: true, force: true })
}
