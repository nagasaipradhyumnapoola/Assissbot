// Assissbot Delta Engine — local, deterministic semantic change detection.
// Compares two observations on plain CPU (no AI, no network) and produces prioritized,
// meaningful changes. Unchanged screens produce no delta, so nothing is re-narrated.
import type { Change, ScreenDelta, ScreenElement, ScreenObservation } from '@shared/types'

const MONEY = /(₹|Rs\.?|INR|\$|€|£)\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i
const ERROR_WORDS =
  /\b(error|failed|failure|invalid|incorrect|declined|insufficient|expired|unavailable|not available|try again|unable|wrong|blocked|denied|timed out|sold out|couldn't|could not)\b/i
const DIALOG_WORDS = /\b(are you sure|confirm|allow|permission|proceed|continue\?|update available|sign in|log in|verify|save changes)\b/i

export interface Money { symbol: string; amount: number }

export function parseMoney(text: string): Money | null {
  const m = MONEY.exec(text)
  if (!m) return null
  const raw = m[1].toLowerCase().replace(/\.$/, '')
  const symbol = raw === 'rs' || raw === 'inr' ? '₹' : m[1]
  const amount = Number(m[2].replace(/,/g, ''))
  return Number.isFinite(amount) ? { symbol, amount } : null
}

export function formatMoney(m: Money): string {
  return Number.isInteger(m.amount) ? `${m.symbol}${m.amount}` : `${m.symbol}${m.amount.toFixed(2)}`
}

const order: Record<Change['importance'], number> = { high: 0, medium: 1, low: 2 }

export function narrate(delta: ScreenDelta, maxItems = 3): string {
  if (delta.changes.length === 0) return 'No changes.'
  const ordered = [...delta.changes].sort((a, b) => order[a.importance] - order[b.importance])
  const head = ordered.slice(0, maxItems).map((c) => c.description.replace(/\.$/, '') + '.').join(' ')
  const rest = ordered.length - maxItems
  return rest > 0 ? `${head} (${rest} more minor change${rest === 1 ? '' : 's'} — ask "what did you skip".)` : head
}

export function fingerprint(o: ScreenObservation): string {
  let h = `${o.process}|${o.title}`
  for (const e of o.elements) h += `|${e.key}:${e.label}:${e.value}:${+e.enabled}${+e.checked}${+e.selected}`
  return h
}

function appLabel(o: ScreenObservation): string {
  return o.title || o.process
}

function contextLabel(label: string): string {
  const m = MONEY.exec(label)
  if (!m) return 'Amount '
  const before = label.slice(0, m.index).trim().replace(/[:\-–]+$/, '').trim()
  return before && before.length <= 30 ? `${before} ` : 'Amount '
}

function describe(e: ScreenElement): string {
  return `${e.role}${e.label ? ` "${e.label.slice(0, 80)}"` : ''}`
}

function compare(was: ScreenElement, now: ScreenElement): Change | null {
  const oldM = parseMoney(was.label) ?? parseMoney(was.value)
  const newM = parseMoney(now.label) ?? parseMoney(now.value)
  if (oldM && newM && Math.abs(oldM.amount - newM.amount) > 0.001) {
    const diff = newM.amount - oldM.amount
    const amount = formatMoney({ symbol: newM.symbol, amount: Math.abs(diff) })
    return {
      kind: 'price',
      importance: diff > 0 ? 'high' : 'medium',
      description: `${contextLabel(now.label)}${diff > 0 ? 'increased' : 'decreased'} from ${formatMoney(oldM)} to ${formatMoney(newM)} (${diff > 0 ? '+' : '−'}${amount}).`,
      key: now.key
    }
  }
  if (was.label !== now.label || was.value !== now.value) {
    const text = `${now.label} ${now.value}`.trim()
    if (ERROR_WORDS.test(text)) return { kind: 'error', importance: 'high', description: `Error shown: "${text.slice(0, 100)}".`, key: now.key }
    if (!now.label && !now.value) return null
    return {
      kind: 'value', importance: 'medium',
      description: `"${(was.label || was.value).slice(0, 50)}" changed to "${(now.label || now.value).slice(0, 50)}".`,
      key: now.key
    }
  }
  if (was.enabled !== now.enabled) {
    return {
      kind: 'state', importance: now.enabled && now.invokable ? 'medium' : 'low',
      description: `"${(now.label || now.role).slice(0, 50)}" is now ${now.enabled ? 'enabled' : 'disabled'}.`, key: now.key
    }
  }
  if (was.checked !== now.checked || was.selected !== now.selected) {
    const state = was.checked !== now.checked ? (now.checked ? 'on' : 'off') : now.selected ? 'selected' : 'deselected'
    return { kind: 'state', importance: 'low', description: `"${(now.label || now.role).slice(0, 50)}" is now ${state}.`, key: now.key }
  }
  return null
}

function classifyAdded(e: ScreenElement): Change {
  const text = `${e.label} ${e.value}`.trim()
  if (e.role === 'dialog') return { kind: 'dialog', importance: 'high', description: `A dialog appeared${text ? `: "${text.slice(0, 100)}"` : ''}.`, key: e.key }
  if (ERROR_WORDS.test(text)) return { kind: 'error', importance: 'high', description: `Error shown: "${text.slice(0, 100)}".`, key: e.key }
  if (DIALOG_WORDS.test(text) && e.invokable) return { kind: 'dialog', importance: 'high', description: `New prompt: "${text.slice(0, 80)}".`, key: e.key }
  if (parseMoney(text)) return { kind: 'price', importance: 'medium', description: `New amount shown: "${text.slice(0, 80)}".`, key: e.key }
  if (e.role === 'progress') return { kind: 'added', importance: 'low', description: 'Loading…', key: e.key }
  return { kind: 'added', importance: 'low', description: `New: ${describe(e)}.`, key: e.key }
}

function dedupe(list: Change[]): Change[] {
  const seen = new Set<string>()
  return list.filter((c) => {
    const k = `${c.kind}|${c.description}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function diff(prev: ScreenObservation | null, curr: ScreenObservation): ScreenDelta {
  if (!prev) {
    return { fromVersion: 0, toVersion: curr.version, process: curr.process, changes: [{ kind: 'window', importance: 'medium', description: `Now on ${appLabel(curr)}.` }] }
  }
  if (prev.process === curr.process && fingerprint(prev) === fingerprint(curr)) {
    return { fromVersion: prev.version, toVersion: curr.version, process: curr.process, changes: [] }
  }
  const changes: Change[] = []

  const switchedApp = prev.process !== curr.process || prev.hwnd !== curr.hwnd
  if (switchedApp || (curr.title && prev.title !== curr.title)) {
    changes.push({ kind: 'window', importance: 'high', description: `Now on ${appLabel(curr)}.` })
    if (switchedApp) {
      // Full window switch: summarize what matters, don't enumerate hundreds of elements.
      for (const e of curr.elements) {
        const t = `${e.label} ${e.value}`
        if (e.role === 'dialog' || ERROR_WORDS.test(t)) changes.push(classifyAdded(e))
      }
      return { fromVersion: prev.version, toVersion: curr.version, process: curr.process, changes: dedupe(changes) }
    }
  }

  const before = new Map(prev.elements.map((e) => [e.key, e]))
  const after = new Map(curr.elements.map((e) => [e.key, e]))

  for (const [key, now] of after) {
    const was = before.get(key)
    if (!was) continue
    const c = compare(was, now)
    if (c) changes.push(c)
  }

  const beforeLabels = new Set(prev.elements.map((e) => e.label))
  for (const [key, e] of after) {
    if (before.has(key)) continue
    if (e.label && beforeLabels.has(e.label)) continue // moved, not new
    changes.push(classifyAdded(e))
  }

  const afterLabels = new Set(curr.elements.map((e) => e.label))
  for (const [key, e] of before) {
    if (after.has(key)) continue
    if (e.label && afterLabels.has(e.label)) continue
    if (e.role === 'progress') changes.push({ kind: 'loading', importance: 'medium', description: 'Loading finished.', key: e.key })
    else if (e.label) changes.push({ kind: 'removed', importance: 'low', description: `"${e.label.slice(0, 60)}" disappeared.`, key: e.key })
  }

  return { fromVersion: prev.version, toVersion: curr.version, process: curr.process, changes: dedupe(changes) }
}

export function minor(d: ScreenDelta): Change[] {
  return d.changes.filter((c) => c.importance === 'low')
}
