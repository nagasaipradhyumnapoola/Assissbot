import { useEffect, useMemo, useState } from 'react'
import { Download, Trash2, X } from 'lucide-react'
import { Segmented } from '@/components/ui/segmented'
import type { HistoryEntry, LiveLogEntry } from '@shared/types'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/card'
import { cn } from '@/lib/utils'

const OUTCOME_COLOR: Record<string, string> = {
  verified: 'var(--verified)', approved: 'var(--verified)', failed: 'var(--failed)', blocked: 'var(--failed)',
  denied: 'var(--faint)', awaiting: 'var(--awaiting)', unknown: 'var(--faint)'
}
const KIND_LABEL: Record<HistoryEntry['kind'], string> = {
  request: 'You asked', action: 'Action', blocked: 'Blocked', confirmation: 'Confirmation', reply: 'Assissbot', error: 'Problem'
}
const LOG_TONE: Record<LiveLogEntry['level'], string> = {
  info: 'text-muted',
  ok: 'text-verified',
  warn: 'text-awaiting',
  error: 'text-failed'
}

/** Explainable action history + real-time multi-process logs — stored only on this PC. */
export function Activity({ initialTab = 'logs' }: { initialTab?: 'logs' | 'activity' | 'learned' | 'memory' }) {
  const [tab, setTab] = useState<'logs' | 'activity' | 'learned' | 'memory'>(initialTab)
  return (
    <div className="h-full overflow-y-auto px-5 py-4">
      <Segmented
        className="mb-5 max-w-[480px]"
        value={tab}
        onChange={setTab}
        options={[['logs', 'Live Logs'], ['activity', 'Activity'], ['learned', 'Learned'], ['memory', 'Memory']]}
      />
      {tab === 'logs' ? <LiveLogsList /> : tab === 'activity' ? <ActivityList /> : tab === 'learned' ? <WorkflowList /> : <MemoryList />}
    </div>
  )
}

function LiveLogsList() {
  const [items, setItems] = useState<LiveLogEntry[]>([])
  useEffect(() => {
    void window.assissbot.logs().then(setItems)
    return window.assissbot.onLog((entry) => setItems((prev) => [...prev.slice(-299), entry]))
  }, [])

  return (
    <div>
      <div className="mb-4 flex items-end justify-between">
        <div>
          <h1 className="font-[family-name:var(--font-editorial)] text-[24px] font-semibold tracking-[-0.02em]">Live Logs</h1>
          <p className="text-[12px] text-faint">Real-time multi-process stream: Rust native engine, policy gate, calendar, mail, and reminders.</p>
        </div>
        {items.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => { void window.assissbot.clearLogs(); setItems([]) }}>
            <Trash2 />Clear
          </Button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="mt-16 text-center text-[13px] text-faint">No runtime logs yet.</p>
      ) : (
        <div className="surface-highlight space-y-1 rounded-[14px] bg-card p-2 font-mono text-[11.5px]">
          {[...items].reverse().map((l) => (
            <div key={l.id} className="flex items-start gap-3 rounded-[9px] px-3 py-2 hover:bg-raised/50">
              <span className="shrink-0 tabular-nums text-faint">{new Date(l.at).toLocaleTimeString()}</span>
              <span className="w-16 shrink-0 uppercase text-muted">[{l.source}]</span>
              <div className="min-w-0 flex-1">
                <span className={cn('font-medium', LOG_TONE[l.level])}>{l.message}</span>
                {l.detail && <div className="mt-0.5 break-all text-faint">{l.detail}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

type WorkflowView = { id: string; name: string; createdAt: number; steps: string[]; asks: number[] }

function WorkflowList() {
  const [items, setItems] = useState<WorkflowView[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const load = () => void window.assissbot.workflows().then(setItems)
  useEffect(load, [])
  return (
    <div>
      <div className="mb-4">
        <h1 className="text-[20px] font-semibold tracking-[-0.03em]">Learned</h1>
        <p className="text-[12.5px] text-faint">Say “watch me”, do it once, then “done teaching”. Replays follow the same safety rules.</p>
      </div>
      {items.length === 0 && <p className="mt-16 text-center text-[13px] text-faint">Nothing learned yet. Try “watch me as morning news”.</p>}
      {items.length > 0 && (
        <div className="surface-highlight divide-y divide-border overflow-hidden rounded-[12px] border border-border bg-card">
          {items.map((w) => (
            <div key={w.id} className="px-4 py-3">
              <div className="flex items-center gap-3">
                <button type="button" aria-expanded={open === w.id} onClick={() => setOpen(open === w.id ? null : w.id)}
                  className="min-w-0 flex-1 cursor-default text-left">
                  <div className="text-[13.5px] font-medium">{w.name}</div>
                  <div className="text-[12px] text-faint">
                    {w.steps.length} steps{w.asks.length ? ` · asks before step ${w.asks.join(', ')}` : ''}
                  </div>
                </button>
                <Button variant="secondary" size="sm" onClick={() => void window.assissbot.send(`run ${w.name}`)}>Run</Button>
                <Button variant="ghost" size="icon" className="size-8 rounded-[8px] text-faint hover:text-failed" aria-label={`Delete ${w.name}`}
                  onClick={async () => { await window.assissbot.deleteWorkflow(w.id); load() }}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
              {open === w.id && (
                <ol className="mt-2.5 space-y-1 border-t border-border/60 pt-2.5 pl-5 text-[12.5px] text-muted [list-style:decimal]">
                  {w.steps.map((s, n) => (
                    <li key={n} className={w.asks.includes(n + 1) ? 'text-awaiting' : undefined}>{s}</li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function MemoryList() {
  const [items, setItems] = useState<{ key: string; value: string; at: number }[]>([])
  const [exported, setExported] = useState<string | null>(null)
  const load = () => void window.assissbot.memories().then(setItems)
  useEffect(load, [])
  return (
    <div>
      <div className="mb-4 flex items-end justify-between">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.03em]">Memory</h1>
          <p className="text-[12.5px] text-faint">Only what you asked Assissbot to remember. Never passwords, PINs or codes.</p>
        </div>
        {items.length > 0 && (
          <Button variant="secondary" size="sm" onClick={async () => setExported(await window.assissbot.exportMemory())}><Download />Export</Button>
        )}
      </div>
      {exported && <p className="mb-3 text-[12px] text-verified">Exported to {exported}</p>}
      {items.length === 0 && <p className="mt-16 text-center text-[13px] text-faint">Nothing saved. Say “remember that my bank is HDFC” — or anything you want kept.</p>}
      {items.length > 0 && (
        <div className="surface-highlight divide-y divide-border overflow-hidden rounded-[12px] border border-border bg-card">
          {items.map((m) => (
            <div key={m.key} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium">{m.key}</div>
                <div className="selectable text-[12.5px] text-muted">{m.value}</div>
              </div>
              <Button variant="ghost" size="icon" className="size-8 rounded-[8px] text-faint hover:text-failed" aria-label={`Forget ${m.key}`}
                onClick={async () => { await window.assissbot.forgetMemory(m.key); load() }}>
                <X className="size-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ActivityList() {
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    void window.assissbot.activity().then(setEntries)
    return window.assissbot.onActivity((e) => setEntries((x) => [...x, e]))
  }, [])

  const groups = useMemo(() => {
    const byDay = new Map<string, HistoryEntry[]>()
    for (const e of [...entries].reverse()) {
      const day = new Date(e.at).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
      byDay.set(day, [...(byDay.get(day) ?? []), e])
    }
    return [...byDay.entries()]
  }, [entries])

  return (
    <div>
      <div className="mb-4 flex items-end justify-between">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.03em]">Activity</h1>
          <p className="text-[12.5px] text-faint">Everything Assissbot did, checked or refused. Stored only on this PC.</p>
        </div>
        {entries.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => { void window.assissbot.clearActivity(); setEntries([]) }}>
            <Trash2 />Clear
          </Button>
        )}
      </div>
      {groups.length === 0 && <p className="mt-16 text-center text-[13px] text-faint">Nothing yet. Ask Assissbot to do something.</p>}
      {groups.map(([day, list]) => (
        <div key={day} className="mb-5">
          <SectionLabel>{day}</SectionLabel>
          <div className="surface-highlight divide-y divide-border overflow-hidden rounded-[12px] border border-border bg-card">
            {list.map((e) => (
              <button key={e.id} type="button" onClick={() => setOpen(open === e.id ? null : e.id)}
                className="block w-full cursor-default px-4 py-3 text-left transition-colors hover:bg-raised">
                <div className="flex items-center gap-2.5">
                  <span className="size-1.5 shrink-0 rounded-[2px]" style={{ background: e.outcome ? OUTCOME_COLOR[e.outcome] : 'var(--faint)' }} />
                  <span className="w-[86px] shrink-0 text-[10.5px] font-medium uppercase tracking-[0.06em] text-faint">{KIND_LABEL[e.kind]}</span>
                  <span className="min-w-0 flex-1 truncate text-[13px]">{e.summary}</span>
                  <span className="shrink-0 text-[11px] tabular-nums text-faint">{new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                {open === e.id && (
                  <div className="selectable mt-2 space-y-1 pl-4 text-[12px] leading-5 text-muted">
                    <div>{e.summary}</div>
                    {e.app && <div className="text-faint">App: {e.app}</div>}
                    {e.risk && <div className="text-faint">Risk: {e.risk}{e.outcome ? ` · Outcome: ${e.outcome}` : ''}</div>}
                    {e.evidence && <div className="whitespace-pre-wrap text-faint">{e.evidence}</div>}
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
