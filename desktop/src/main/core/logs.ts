// Central multi-process telemetry log streamed live to the UI Logs panel.
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import type { LiveLogEntry, LogLevel, LogSource } from '@shared/types'
import { redact } from './sensitive'

const MAX_LOGS = 300

class LiveLogger extends EventEmitter {
  private entries: LiveLogEntry[] = []

  add(source: LogSource, level: LogLevel, message: string, detail?: string): LiveLogEntry {
    const entry: LiveLogEntry = {
      id: randomUUID(),
      at: Date.now(),
      source,
      level,
      message: redact(message).slice(0, 300),
      detail: detail ? redact(detail).slice(0, 500) : undefined
    }
    this.entries.push(entry)
    if (this.entries.length > MAX_LOGS) this.entries.shift()
    this.emit('log', entry)
    return entry
  }

  recent(): LiveLogEntry[] {
    return [...this.entries]
  }

  clear(): void {
    this.entries = []
  }
}

export const logs = new LiveLogger()
