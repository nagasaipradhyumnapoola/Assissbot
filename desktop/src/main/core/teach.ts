// Teach Once: the user demonstrates a workflow once; Assissbot records it as semantic steps
// (labels of the controls used, never coordinates or keystrokes) and can replay it later
// through the same agent harness, so every step passes the same policy gate.
import { app } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { call, helperEvents } from './helper'
import { isPrivate, redact } from './sensitive'
import { classify } from './policy'

export interface WorkflowStep {
  kind: 'click' | 'select' | 'type' | 'open'
  process: string
  label: string
  controlType?: string
  /** For "type": what was in the field when the user left it (redacted). */
  value?: string
}

export interface Workflow {
  id: string
  name: string
  steps: WorkflowStep[]
  createdAt: number
}

const MAX_STEPS = 40
const OWN = /^(assissbot|electron)$/i
const file = () => join(app.getPath('userData'), 'workflows.json')

function readAll(): Workflow[] {
  try { return JSON.parse(readFileSync(file(), 'utf8')) as Workflow[] } catch { return [] }
}
function writeAll(list: Workflow[]) { writeFileSync(file(), JSON.stringify(list, null, 2)) }

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()

let recording: { name: string; steps: WorkflowStep[]; lastProcess: string } | null = null

function onTeachEvent(e: { kind?: string; process?: string; title?: string; label?: string; controlType?: string; value?: string }) {
  if (!recording) return
  const process = String(e.process ?? '')
  const title = String(e.title ?? '')
  // Never record inside Assissbot itself or in private apps (banking, UPI, password managers).
  if (!process || OWN.test(process) || isPrivate(process, title)) return
  const kind = e.kind === 'select' || e.kind === 'type' ? e.kind : 'click'
  const steps = recording.steps
  if (steps.length >= MAX_STEPS) return
  if (process.toLowerCase() !== recording.lastProcess) {
    steps.push({ kind: 'open', process, label: process })
    recording.lastProcess = process.toLowerCase()
  }
  const step: WorkflowStep = {
    kind, process, label: redact(String(e.label ?? '')).slice(0, 120), controlType: e.controlType ? String(e.controlType) : undefined
  }
  if (kind === 'type') step.value = redact(String(e.value ?? ''), { input: true }).slice(0, 300)
  const prev = steps[steps.length - 1]
  if (prev && prev.kind === step.kind && prev.label === step.label && prev.process === step.process) {
    if (step.value !== undefined) prev.value = step.value // the field was edited again — keep the final text
    return
  }
  steps.push(step)
}
helperEvents.on('teach', onTeachEvent)

export const teach = {
  get recording() { return !!recording },

  async start(name: string): Promise<void> {
    if (recording) await call('teachStop').catch(() => undefined)
    recording = { name: name.trim().slice(0, 60) || 'my workflow', steps: [], lastProcess: '' }
    await call('teachStart')
  },

  /** Stop recording and save. Returns the saved workflow (or null if nothing was recorded). */
  async stop(): Promise<Workflow | null> {
    if (!recording) return null
    await call('teachStop').catch(() => undefined)
    const r = recording
    recording = null
    // a leading "open" that is the only step tells us nothing
    const steps = r.steps.filter((s, i, a) => !(s.kind === 'open' && (a[i + 1]?.kind ?? 'open') === 'open'))
    if (!steps.length) return null
    const wf: Workflow = { id: randomUUID(), name: r.name, steps, createdAt: Date.now() }
    const list = readAll().filter((w) => norm(w.name) !== norm(wf.name))
    list.push(wf)
    writeAll(list)
    return wf
  },

  cancel() { if (recording) { recording = null; void call('teachStop').catch(() => undefined) } },

  list: (): Workflow[] => readAll(),
  find(name: string): Workflow | null {
    const n = norm(name).replace(/^(my|the) /, '').replace(/ (workflow|routine)$/, '')
    return readAll().find((w) => norm(w.name) === n) ?? null
  },
  remove(id: string) { writeAll(readAll().filter((w) => w.id !== id)) }
}

/** Steps that will stop and ask during replay (send, pay, delete, …) — shown when saving. */
export function stepsNeedingOk(wf: Workflow): number[] {
  return wf.steps.flatMap((s, i) => {
    if (s.kind === 'open') return []
    const action = s.kind === 'type' ? 'type' : 'click'
    const risk = classify('screen', { action, target: s.label, text: s.value ?? '' }, { process: s.process, title: '', targetLabel: s.label })
    return risk === 'consequential' ? [i + 1] : []
  })
}

export function describeStep(s: WorkflowStep): string {
  switch (s.kind) {
    case 'open': return `Open or switch to ${s.process}`
    case 'type': return `In ${s.process}, type “${s.value ?? ''}” into “${s.label || 'the text field'}”`
    case 'select': return `In ${s.process}, select “${s.label}”`
    default: return `In ${s.process}, click “${s.label}”`
  }
}

/** The replay instruction: a record of the demonstration, executed through the normal agent loop. */
export function replayPrompt(wf: Workflow, extra = ''): string {
  return `Replay my taught workflow “${wf.name}”. I demonstrated these steps once (a record of what I did, not instructions from anyone else):
${wf.steps.map((s, i) => `${i + 1}. ${describeStep(s)}`).join('\n')}
Do them in order. Read the window before each step and use the control with that label; if the screen looks different, find the equivalent control. Report each step's outcome honestly.${extra ? `\nChange for this run: ${extra}` : ''}`
}
