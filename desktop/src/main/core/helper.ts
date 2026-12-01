// Bridge to the native Windows UI Automation helper (assissbot-uia.exe), JSON lines over stdio.
import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { EventEmitter } from 'node:events'

/** Unsolicited helper events: "wake" (wake phrase heard), "stopWord" (stop heard), "restarted". */
export const helperEvents = new EventEmitter()

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

let child: ChildProcessWithoutNullStreams | null = null
let nextId = 1
const pending = new Map<number, Pending>()
let ready: Promise<void> | null = null
let restarts = 0

export function helperPath(): string {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, 'helper', 'assissbot-uia.exe')]
    : [
        join(app.getAppPath(), 'resources', 'helper', 'assissbot-uia.exe'),
        join(app.getAppPath(), 'helper', 'AssissbotUia', 'bin', 'Release', 'net10.0-windows', 'assissbot-uia.exe')
      ]
  const found = candidates.find((p) => existsSync(p))
  if (!found) throw new Error('The Windows automation helper is missing. Reinstall Assissbot.')
  return found
}

function start(): Promise<void> {
  if (ready) return ready
  ready = new Promise<void>((resolve, reject) => {
    let started = false
    try {
      child = spawn(helperPath(), [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    } catch (e) {
      ready = null
      return reject(e as Error)
    }
    const rl = createInterface({ input: child.stdout })
    rl.on('line', (line) => {
      let msg: { id?: number; ok?: boolean; result?: unknown; error?: string; event?: string }
      try { msg = JSON.parse(line) } catch { return }
      if (msg.event === 'ready') { started = true; resolve(); if (restarts++ > 0) helperEvents.emit('restarted'); return }
      if (msg.event) { helperEvents.emit(msg.event, msg); return }
      if (typeof msg.id !== 'number') return
      const p = pending.get(msg.id)
      if (!p) return
      pending.delete(msg.id)
      clearTimeout(p.timer)
      if (msg.ok) p.resolve(msg.result)
      else p.reject(new Error(msg.error ?? 'Helper error'))
    })
    child.stderr.on('data', () => { /* diagnostics only; never surfaced raw */ })
    child.on('exit', () => {
      for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('The automation helper stopped.')) }
      pending.clear()
      child = null
      ready = null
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
      reject(new Error(`The automation helper timed out on "${cmd}".`))
    }, timeoutMs)
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
    child!.stdin.write(JSON.stringify({ id, cmd, excludePids: [process.pid], ...args }) + '\n')
  })
}

export function stopHelper(): void {
  child?.kill()
  child = null
  ready = null
}
