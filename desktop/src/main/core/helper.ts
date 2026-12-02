// Bridge to the native OS automation helper (Windows: assissbot-uia.exe, macOS: assissbot-mac),
// JSON lines over stdio with serialized request queue and live multi-process logging.
import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { EventEmitter } from 'node:events'
import { logs } from './logs'

/** Unsolicited helper events: "wake" (wake phrase heard), "stopWord" (stop heard), "restarted". */
export const helperEvents = new EventEmitter()

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout; cmd: string }

let child: ChildProcessWithoutNullStreams | null = null
let nextId = 1
const pending = new Map<number, Pending>()
let ready: Promise<void> | null = null
let restarts = 0

export function helperPath(): string {
  const isMac = process.platform === 'darwin'
  const bin = isMac ? 'assissbot-helper' : 'assissbot-helper.exe'
  const legacyBin = isMac ? 'assissbot-mac' : 'assissbot-uia.exe'
  const candidates = app.isPackaged
    ? [
        join(process.resourcesPath, 'helper', bin),
        join(process.resourcesPath, 'helper', legacyBin)
      ]
    : isMac
      ? [
          join(app.getAppPath(), 'resources', 'helper', bin),
          join(app.getAppPath(), 'helper', 'assissbot-rs', 'target', 'release', bin),
          join(app.getAppPath(), 'resources', 'helper', legacyBin),
          join(app.getAppPath(), 'helper', 'AssissbotMac', '.build', 'release', legacyBin)
        ]
      : [
          join(app.getAppPath(), 'resources', 'helper', bin),
          join(app.getAppPath(), 'helper', 'assissbot-rs', 'target', 'release', bin),
          join(app.getAppPath(), 'resources', 'helper', legacyBin),
          join(app.getAppPath(), 'helper', 'AssissbotUia', 'bin', 'Release', 'net10.0-windows', legacyBin)
        ]
  const found = candidates.find((p) => existsSync(p))
  if (!found) {
    throw new Error(`The ${isMac ? 'macOS' : 'Windows'} automation helper is missing. Reinstall Assissbot.`)
  }
  return found
}

function start(): Promise<void> {
  if (ready) return ready
  ready = new Promise<void>((resolve, reject) => {
    let started = false
    let path = ''
    try {
      path = helperPath()
      child = spawn(path, [`--parent-pid=${process.pid}`], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    } catch (e) {
      ready = null
      logs.add('helper', 'error', 'Failed to spawn automation helper', (e as Error).message)
      return reject(e as Error)
    }
    const rl = createInterface({ input: child.stdout })
    rl.on('line', (line) => {
      let msg: { id?: number; ok?: boolean; result?: unknown; error?: string; event?: string; pid?: number }
      try { msg = JSON.parse(line) } catch { return }
      if (msg.event === 'ready') {
        started = true
        logs.add('helper', 'ok', `Native helper ready (pid ${msg.pid ?? child?.pid ?? '?'})`, path)
        resolve()
        if (restarts++ > 0) helperEvents.emit('restarted')
        return
      }
      if (msg.event) {
        logs.add('helper', 'info', `Helper event: ${msg.event}`)
        helperEvents.emit(msg.event, msg)
        return
      }
      if (typeof msg.id !== 'number') return
      const p = pending.get(msg.id)
      if (!p) return
      pending.delete(msg.id)
      clearTimeout(p.timer)
      if (msg.ok) p.resolve(msg.result)
      else {
        logs.add('helper', 'warn', `Helper command "${p.cmd}" failed`, msg.error ?? 'Helper error')
        p.reject(new Error(msg.error ?? 'Helper error'))
      }
    })
    child.stderr.on('data', () => { /* diagnostics only; never surfaced raw */ })
    child.on('exit', (code) => {
      for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('The automation helper stopped.')) }
      pending.clear()
      child = null
      ready = null
      logs.add('helper', 'warn', `Automation helper exited (code ${code ?? 'null'})`)
      if (!started) reject(new Error('The automation helper failed to start.'))
    })
  })
  return ready
}

export async function call<T = unknown>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<T> {
  await start()
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      logs.add('helper', 'error', `Helper timed out on "${cmd}" (${timeoutMs} ms)`)
      reject(new Error(`The automation helper timed out on "${cmd}".`))
    }, timeoutMs)
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer, cmd })
    child!.stdin.write(JSON.stringify({ id, cmd, excludePids: [process.pid], ...args }) + '\n')
  })
}

export function stopHelper(): void {
  try { child?.stdin.end() } catch { /* ignore */ }
  child?.kill()
  child = null
  ready = null
}
