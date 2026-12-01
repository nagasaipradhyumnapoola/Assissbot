import { useEffect, useMemo, useState } from 'react'
import { Download, Trash2, X } from 'lucide-react'
import { Segmented } from '@/components/ui/segmented'
import type { HistoryEntry } from '@shared/types'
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

/** Explainable action history: every request, action, check, block and approval — on this PC only. */
export function Activity() {
  const [tab, setTab] = useState<'activity' | 'learned' | 'memory'>('activity')
  return (
    <div className="h-full overflow-y-auto px-4 pb-24 pt-2">
      <Segmented className="mb-5" value={tab} onChange={setTab} options={[['activity', 'Activity'], ['learned', 'Learned'], ['memory', 'Memory']]} />
      {tab === 'activity' ? <ActivityList /> : tab === 'learned' ? <WorkflowList /> : <MemoryList />}
    </div>
  )
}

type WorkflowView = { id: string; name: string; createdAt: number; steps: string[]; asks: number[] }

/** Workflows taught once by demonstration — review each step, run, or delete. */
function WorkflowList() {
  const [items, setItems] = useState<WorkflowView[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const load = () => void window.assissbot.workflows().then(setItems)
  useEffect(load, [])
  return (
    <div>
      <div className="mb-4">
        <h1 className="text-[22px] font-semibold tracking-[-0.03em]">Learned</h1>
        <p className="text-[12.5px] text-faint">Say “watch me”, do it once, then “done teaching”. Replays follow the same safety rules.</p>
      </div>
      {items.length === 0 && <p className="mt-16 text-center text-[13px] text-faint">Nothing learned yet. Try “watch me as morning news”.</p>}
      {items.length > 0 && (
        <div className="overflow-hidden rounded-[18px] border border-border bg-card">
          {items.map((w, i) => (
            <div key={w.id} className={cn('px-4 py-3', i > 0 && 'border-t border-border')}>
              <div className="flex items-center gap-3">
                <button type="button" aria-expanded={open === w.id} onClick={() => setOpen(open === w.id ? null : w.id)}
                  className="min-w-0 flex-1 cursor-default text-left">
                  <div className="text-[13.5px] font-medium">{w.name}</div>
                  <div className="text-[12px] text-faint">
                    {w.steps.length} steps{w.asks.length ? ` · asks before step ${w.asks.join(', ')}` : ''}
                  </div>
                </button>
                <Button variant="ghost" size="sm" onClick={() => void window.assissbot.send(`run ${w.name}`)}>Run</Button>
                <button type="button" aria-label={`Delete ${w.name}`} onClick={async () => { await window.assissbot.deleteWorkflow(w.id); load() }}
                  className="pressable grid size-8 shrink-0 cursor-default place-items-center rounded-[8px] text-faint hover:bg-raised hover:text-failed">
                  <Trash2 className="size-4" />
                </button>
              </div>
              {open === w.id && (
                <ol className="mt-2 space-y-1 pl-5 text-[12.5px] text-muted [list-style:decimal]">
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

/** Everything Assissbot was explicitly asked to remember — inspect, delete, export. */
function MemoryList() {
  const [items, setItems] = useState<{ key: string; value: string; at: number }[]>([])
  const [exported, setExported] = useState<string | null>(null)
  const load = () => void window.assissbot.memories().then(setItems)
  useEffect(load, [])
  return (
    <div>
      <div className="mb-4 flex items-end justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.03em]">Memory</h1>
          <p className="text-[12.5px] text-faint">Only what you asked Assissbot to remember. Never passwords, PINs or codes.</p>
        </div>
        {items.length > 0 && (
          <Button variant="ghost" size="sm" onClick={async () => setExported(await window.assissbot.exportMemory())}><Download />Export</Button>
        )}
      </div>
      {exported && <p className="mb-3 text-[12px] text-verified">Exported to {exported}</p>}
      {items.length === 0 && <p className="mt-16 text-center text-[13px] text-faint">Nothing saved. Say “remember that my bank is HDFC” — or anything you want kept.</p>}
      {items.length > 0 && (
        <div className="overflow-hidden rounded-[18px] border border-border bg-card">
          {items.map((m, i) => (
            <div key={m.key} className={cn('flex items-start gap-3 px-4 py-3', i > 0 && 'border-t border-border')}>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium">{m.key}</div>
                <div className="selectable text-[12.5px] text-muted">{m.value}</div>
              </div>
              <button type="button" aria-label={`Forget ${m.key}`} onClick={async () => { await window.assissbot.forgetMemory(m.key); load() }}
                className="pressable grid size-8 shrink-0 cursor-default place-items-center rounded-[8px] text-faint hover:bg-raised hover:text-failed">
                <X className="size-4" />
              </button>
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
          <h1 className="text-[22px] font-semibold tracking-[-0.03em]">Activity</h1>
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
        <div key={day} className="mb-6">
          <SectionLabel>{day}</SectionLabel>
          <div className="overflow-hidden rounded-[18px] border border-border bg-card">
            {list.map((e, i) => (
              <button key={e.id} type="button" onClick={() => setOpen(open === e.id ? null : e.id)}
                className={cn('block w-full cursor-default px-4 py-3 text-left hover:bg-raised transition-colors', i > 0 && 'border-t border-border')}>
                <div className="flex items-center gap-2.5">
                  <span className="size-1.5 shrink-0 rounded-full" style={{ background: e.outcome ? OUTCOME_COLOR[e.outcome] : 'var(--faint)' }} />
                  <span className="w-[86px] shrink-0 text-[11px] font-medium uppercase tracking-[0.06em] text-faint">{KIND_LABEL[e.kind]}</span>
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
