// Personal workspace store: Planner tasks, Calendar events, Mail cache, .ics parser,
// email task/meeting extraction, and sandboxed Personal Vault storage.
import { app } from 'electron'
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import type {
  CalendarEvent,
  MailMessage,
  PlannerTask,
  TaskStatus,
  VaultEntry
} from '@shared/types'
import { redact } from './sensitive'
export { extractFromEmail, extractMeetingLink, parseIcsEvents } from './parsers'

interface PersonalState {
  tasks: PlannerTask[]
  events: CalendarEvent[]
  mail: MailMessage[]
}

const dataFile = () => join(app.getPath('userData'), 'personal-data.json')

class PersonalStore extends EventEmitter {
  private state: PersonalState | null = null

  private load(): PersonalState {
    if (this.state) return this.state
    try {
      const raw = JSON.parse(readFileSync(dataFile(), 'utf8')) as Partial<PersonalState>
      this.state = {
        tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
        events: Array.isArray(raw.events) ? raw.events : [],
        mail: Array.isArray(raw.mail) ? raw.mail : []
      }
    } catch {
      this.state = { tasks: [], events: [], mail: [] }
    }
    return this.state
  }

  private save() {
    const s = this.load()
    const dir = app.getPath('userData')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(dataFile(), JSON.stringify(s, null, 2))
    this.emit('changed')
  }

  // ── Planner Tasks ──────────────────────────────────────────────────────────
  listTasks(): PlannerTask[] {
    return [...this.load().tasks].sort((a, b) => (a.dueAt ?? Number.MAX_SAFE_INTEGER) - (b.dueAt ?? Number.MAX_SAFE_INTEGER) || b.updatedAt - a.updatedAt)
  }

  addTask(input: {
    title: string
    description?: string
    status?: TaskStatus
    dueAt?: number
    tags?: string[]
    source?: PlannerTask['source']
    checklist?: { text: string; done: boolean }[]
    reminderMinutes?: number
  }): PlannerTask {
    const now = Date.now()
    const t: PlannerTask = {
      id: randomUUID(),
      title: redact(input.title.trim()).slice(0, 160),
      description: redact((input.description ?? '').trim()).slice(0, 600),
      status: input.status ?? 'todo',
      dueAt: input.dueAt,
      tags: (input.tags ?? ['Task']).slice(0, 5).map((x) => x.trim().slice(0, 24)).filter(Boolean),
      source: input.source ?? 'manual',
      checklist: input.checklist ?? [],
      reminderMinutes: input.reminderMinutes,
      createdAt: now,
      updatedAt: now
    }
    this.load().tasks.unshift(t)
    this.save()
    return t
  }

  updateTask(id: string, patch: Partial<Pick<PlannerTask, 'title' | 'description' | 'status' | 'dueAt' | 'tags' | 'checklist' | 'reminderMinutes'>>): PlannerTask | null {
    const s = this.load()
    const t = s.tasks.find((x) => x.id === id)
    if (!t) return null
    if (patch.title !== undefined) t.title = redact(patch.title.trim()).slice(0, 160)
    if (patch.description !== undefined) t.description = redact(patch.description.trim()).slice(0, 600)
    if (patch.status !== undefined) t.status = patch.status
    if (patch.dueAt !== undefined) t.dueAt = patch.dueAt
    if (patch.tags !== undefined) t.tags = patch.tags.slice(0, 5)
    if (patch.checklist !== undefined) t.checklist = patch.checklist
    if (patch.reminderMinutes !== undefined) t.reminderMinutes = patch.reminderMinutes
    t.updatedAt = Date.now()
    this.save()
    return t
  }

  deleteTask(id: string): boolean {
    const s = this.load()
    const before = s.tasks.length
    s.tasks = s.tasks.filter((x) => x.id !== id)
    if (s.tasks.length === before) return false
    this.save()
    return true
  }

  // ── Calendar Events ────────────────────────────────────────────────────────
  listEvents(): CalendarEvent[] {
    return [...this.load().events].sort((a, b) => a.startAt - b.startAt)
  }

  addLocalEvent(input: { title: string; startAt: number; endAt?: number; location?: string; meetingLink?: string; description?: string }): CalendarEvent {
    const ev: CalendarEvent = {
      id: `local:${randomUUID()}`,
      title: redact(input.title.trim()).slice(0, 160),
      startAt: input.startAt,
      endAt: input.endAt ?? input.startAt + 3600_000,
      location: input.location?.trim().slice(0, 160),
      meetingLink: input.meetingLink?.trim().slice(0, 300),
      description: input.description ? redact(input.description.trim()).slice(0, 500) : undefined,
      source: 'local'
    }
    this.load().events.push(ev)
    this.save()
    return ev
  }

  upsertSyncedEvents(source: 'google' | 'ics', incoming: Omit<CalendarEvent, 'remindedLead' | 'remindedStart'>[]): CalendarEvent[] {
    const s = this.load()
    const prevById = new Map(s.events.map((e) => [e.id, e]))
    const keptOther = s.events.filter((e) => e.source !== source)
    const merged = incoming.map((e) => {
      const old = prevById.get(e.id)
      return {
        ...e,
        source,
        remindedLead: old?.remindedLead ?? false,
        remindedStart: old?.remindedStart ?? false
      }
    })
    s.events = [...keptOther, ...merged]
    this.save()
    return this.listEvents()
  }

  markEventReminded(id: string, kind: 'lead' | 'start') {
    const ev = this.load().events.find((e) => e.id === id)
    if (!ev) return
    if (kind === 'lead') ev.remindedLead = true
    else ev.remindedStart = true
    this.save()
  }

  deleteEvent(id: string): boolean {
    const s = this.load()
    const before = s.events.length
    s.events = s.events.filter((e) => e.id !== id)
    if (s.events.length === before) return false
    this.save()
    return true
  }

  // ── Mail Cache ─────────────────────────────────────────────────────────────
  listMail(): MailMessage[] {
    return [...this.load().mail].sort((a, b) => b.date - a.date)
  }

  setMail(messages: MailMessage[]) {
    this.load().mail = messages.slice(0, 60)
    this.save()
  }
}

export const personal = new PersonalStore()

// ── Personal Vault (Sandboxed to Documents\Assissbot or isolated test vault) ──
export function vaultRoot(): string {
  const custom = process.env.ASSISSBOT_DATA_DIR?.trim()
  const root = custom ? join(custom, 'vault') : join(app.getPath('documents'), 'Assissbot')
  if (!existsSync(root)) mkdirSync(root, { recursive: true })
  return resolve(root)
}

export function safeVaultPath(relPath: string): string | null {
  const root = vaultRoot()
  const clean = relPath.trim().replace(/^[/\\]+/, '')
  if (!clean || /[<>:"|?*]/.test(clean.replace(/^[a-z]:/i, 'X'))) return null
  const p = resolve(root, clean)
  return p.startsWith(root + sep) ? p : null
}

export function vaultList(relDir = ''): VaultEntry[] {
  const root = vaultRoot()
  const target = relDir.trim() ? safeVaultPath(relDir) : root
  if (!target || !existsSync(target)) return []
  const out: VaultEntry[] = []
  for (const name of readdirSync(target)) {
    const full = join(target, name)
    let st
    try { st = statSync(full) } catch { continue }
    const relPath = full.slice(root.length + 1).replace(/\\/g, '/')
    const kind = st.isDirectory() ? 'folder' : 'file'
    out.push({
      name,
      relPath,
      kind,
      ext: kind === 'folder' ? 'DIR' : (extname(name).replace('.', '').toUpperCase() || 'TXT'),
      size: st.size,
      updatedAt: st.mtimeMs,
      source: 'Vault'
    })
  }
  return out.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1))
}

export function vaultCreateFolder(relPath: string): boolean {
  const p = safeVaultPath(relPath)
  if (!p) return false
  if (!existsSync(p)) mkdirSync(p, { recursive: true })
  return true
}

export function vaultRead(relPath: string): string | null {
  const p = safeVaultPath(relPath)
  if (!p || !existsSync(p) || statSync(p).isDirectory()) return null
  return readFileSync(p, 'utf8').slice(0, 64_000)
}

export function vaultWrite(relPath: string, content: string): boolean {
  const p = safeVaultPath(relPath)
  if (!p) return false
  const parent = resolve(p, '..')
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true })
  writeFileSync(p, content)
  return true
}

export function vaultDelete(relPath: string): boolean {
  const p = safeVaultPath(relPath)
  if (!p || !existsSync(p)) return false
  const st = statSync(p)
  if (st.isDirectory()) rmSync(p, { recursive: true, force: true })
  else unlinkSync(p)
  return true
}
