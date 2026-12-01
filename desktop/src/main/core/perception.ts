// Perception Engine + hub: turns the helper's UIA snapshot into a redacted semantic model,
// versions it, runs the Delta engine, and keeps the history the agent and narration share.
import { EventEmitter } from 'node:events'
import type { ElementRole, ScreenDelta, ScreenElement, ScreenObservation } from '@shared/types'
import { call } from './helper'
import { diff, minor } from './delta'
import { hasSecretContext, isPrivate, redact } from './sensitive'

interface RawElement {
  key: string; runtimeId: string; controlType: string; name: string; value: string; automationId: string; className?: string; inWeb?: boolean
  bounds: [number, number, number, number]; enabled: boolean; focused: boolean; password: boolean
  invokable: boolean; editable: boolean; scrollable: boolean; checked: boolean; selected: boolean
}
interface RawObservation { hwnd: number; title: string; process: string; pid: number; elements: RawElement[] }
export interface WindowInfo { hwnd: number; title?: string; process?: string; pid?: number }

const ROLE: Record<string, ElementRole> = {
  Button: 'button', SplitButton: 'button', MenuItem: 'menu', Menu: 'menu', MenuBar: 'menu', Edit: 'input',
  Document: 'text', Text: 'text', Hyperlink: 'link', Image: 'image', CheckBox: 'checkbox', RadioButton: 'checkbox',
  List: 'list', ListItem: 'button', Tree: 'list', TreeItem: 'button', DataGrid: 'list', Table: 'list',
  Window: 'dialog', ProgressBar: 'progress', Tab: 'tab', TabItem: 'tab', ComboBox: 'input', Slider: 'input',
  Spinner: 'input', Pane: 'container', Group: 'container', ToolBar: 'container', StatusBar: 'text', TitleBar: 'container'
}

const MAX_HISTORY = 40

class PerceptionHub extends EventEmitter {
  private version = 0
  latest: ScreenObservation | null = null
  private history: ScreenDelta[] = []
  sessionStart = 0

  get currentVersion() { return this.latest?.version ?? 0 }

  async windowInfo(): Promise<WindowInfo> {
    return call<WindowInfo>('windowInfo', {}, 5_000)
  }

  /** Capture the target window now, ingest it, and return the (possibly unchanged) latest. */
  async refresh(): Promise<ScreenObservation> {
    let raw = await call<RawObservation>('observe', { max: 350 }, 20_000)
    // Chromium/Electron apps build their accessibility tree lazily on the first query.
    if (raw.elements.length < 8 && /^(chrome|msedge|brave|electron|opera|vivaldi|firefox|code|slack|discord|teams|ms-teams|whatsapp|spotify)$/i.test(raw.process)) {
      await new Promise((r) => setTimeout(r, 400))
      raw = await call<RawObservation>('observe', { max: 350, hwnd: raw.hwnd }, 20_000)
    }
    const obs = this.toObservation(raw)
    this.ingest(obs)
    return this.latest ?? obs
  }

  private toObservation(raw: RawObservation): ScreenObservation {
    const version = ++this.version
    if (isPrivate(raw.process, raw.title)) {
      // Banking / password apps: only the fact that it is open. Nothing else is captured.
      return {
        version, hwnd: raw.hwnd, process: raw.process, title: 'Private app', timestamp: Date.now(), private: true,
        elements: [{
          key: 'private', runtimeId: '', role: 'text', label: 'Private app — Assissbot does not read this window. Complete this step yourself.',
          value: '', bounds: [0, 0, 0, 0], enabled: true, focused: false, invokable: false, editable: false,
          scrollable: false, checked: false, selected: false
        }]
      }
    }
    const force = raw.elements.some((e) => hasSecretContext(e.name)) || hasSecretContext(raw.title)
    const elements: ScreenElement[] = raw.elements.map((e) => ({
      key: e.key,
      runtimeId: e.runtimeId,
      className: e.className ?? '',
      automationId: e.automationId,
      inWeb: e.inWeb ?? true,
      role: ROLE[e.controlType] ?? (e.invokable ? 'button' : 'text'),
      label: e.password ? 'password field' : redact(e.name, { force }),
      value: e.password ? '' : redact(e.value, { input: e.editable, force }),
      bounds: e.bounds,
      enabled: e.enabled, focused: e.focused, invokable: e.invokable, editable: e.editable,
      scrollable: e.scrollable, checked: e.checked, selected: e.selected
    }))
    return { version, hwnd: raw.hwnd, process: raw.process, title: redact(raw.title, { force }), timestamp: Date.now(), private: false, elements }
  }

  /** Returns the delta, or null for an unchanged screen (which is never re-announced). */
  ingest(obs: ScreenObservation): ScreenDelta | null {
    const d = diff(this.latest, obs)
    if (this.latest && d.changes.length === 0) return null
    this.latest = obs
    this.history.push(d)
    if (this.history.length > MAX_HISTORY) this.history.shift()
    this.emit('delta', d)
    return d
  }

  deltasSince(version: number): ScreenDelta[] {
    return this.history.filter((d) => d.toVersion > version)
  }

  skippedSince(version: number) {
    return this.deltasSince(version).flatMap(minor)
  }

  markSessionStart() { this.sessionStart = this.currentVersion }

  /**
   * THE single resolver used by both the policy and the executor, so the element that was
   * authorized is exactly the element that gets activated. Exact label first, then substring.
   */
  resolve(query: string, editableOnly = false): { element: ScreenElement | null; ambiguous: boolean } {
    const q = query.toLowerCase().trim()
    const els = (this.latest?.elements ?? []).filter((e) => (!editableOnly || e.editable) && e.bounds[2] > e.bounds[0])
    if (!q) {
      if (!editableOnly) return { element: null, ambiguous: false }
      const focused = els.filter((e) => e.focused)
      const pick = focused.length ? focused : els
      return { element: pick[0] ?? null, ambiguous: pick.length > 1 && focused.length !== 1 }
    }
    const exact = els.filter((e) => e.label.toLowerCase() === q)
    if (exact.length) return { element: exact[0], ambiguous: distinct(exact) > 1 }
    const partial = els.filter((e) => e.label.toLowerCase().includes(q))
    if (!partial.length) return { element: null, ambiguous: false }
    const preferred = partial.filter((e) => e.invokable || e.editable)
    const pool = preferred.length ? preferred : partial
    return { element: pool[0], ambiguous: distinct(pool) > 1 }
  }

  /** Keys of the numbered list last shown to the model (element N = listed[N-1]). */
  private listed: string[] = []

  /**
   * Resolve "element N" from the model's last screen read to the SAME element now, by
   * identity. If it is gone (screen changed), returns null — never a different element.
   */
  byNumber(n: number): ScreenElement | null {
    const key = this.listed[n - 1]
    if (!key) return null
    return this.latest?.elements.find((e) => e.key === key) ?? null
  }

  toPrompt(o: ScreenObservation | null = this.latest, max = 70): string {
    if (!o) return 'No window is visible.'
    const shown = o.elements.filter((e) => e.label || e.invokable || e.editable).slice(0, max)
    this.listed = shown.map((e) => e.key)
    const lines = shown.map((e, i) => {
      let s = `${i + 1}. ${e.role}${e.label ? ` "${e.label.slice(0, 90)}"` : ''}`
      if (e.value && e.value !== e.label) s += ` value="${e.value.slice(0, 70)}"`
      if (!e.enabled) s += ' (disabled)'
      if (e.checked) s += ' (on)'
      if (e.selected) s += ' (selected)'
      if (e.focused) s += ' (focused)'
      return s
    })
    const hidden = o.elements.length - shown.length
    return [`Window: ${o.title} [${o.process}] (screen v${o.version})`, ...lines,
      hidden > 0 ? `(+${hidden} more elements — say "read everything")` : ''].filter(Boolean).join('\n')
  }
}

function distinct(list: ScreenElement[]) {
  return new Set(list.map((e) => e.bounds.join(','))).size
}

export const perception = new PerceptionHub()
