import { useEffect, useRef, useState } from 'react'
import {
  AppWindow, ArrowUp, BellRing, CalendarDays, Check, CircleDashed, Eye,
  GraduationCap, History, LoaderCircle, Mail, Mic, ScanText, Square, TriangleAlert, X, type LucideIcon
} from 'lucide-react'
import type { AgentPhase, CalendarEvent, ChatMessage, PendingAuthorization, PlannerTask } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Card, SectionLabel } from '@/components/ui/card'
import { Orb, type OrbState } from '@/components/Orb'
import { Mark } from '@/components/Mark'
import { formatShortcutKeys } from '@/components/ShortcutRecorder'
import type { VoiceState } from '@/hooks/useVoice'
import { cn } from '@/lib/utils'

interface Props {
  userName: string
  handsFree: boolean
  hotkey: string
  messages: ChatMessage[]
  phase: AgentPhase
  step: string | null
  pending: PendingAuthorization | null
  error: string | null
  voiceState: VoiceState
  voiceError: string | null
  amplitude: number
  onSend: (text: string) => void
  onOrb: () => void
  onStop: () => void
  onApprove: () => void
  onDeny: () => void
  onDismissError: () => void
  onJump: (tab: 'planner' | 'mail' | 'calendar' | 'vault') => void
}

const SUGGESTIONS: [LucideIcon, string, string][] = [
  [AppWindow, 'Apps', 'Open Notepad and write a shopping list'],
  [CalendarDays, 'Calendar', 'What meetings do I have today?'],
  [Mail, 'Mail', 'Check my inbox and extract tasks and meetings'],
  [Eye, 'Screen', "What's on my screen right now?"],
  [ScanText, 'Camera', 'Read this letter'],
  [GraduationCap, 'Teach', 'Watch me as morning news']
]

type Unfinished = { goal: string; steps: number; state: 'running' | 'paused'; updatedAt: number }

export function Home(p: Props) {
  const [input, setInput] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const busy = p.phase === 'understanding' || p.phase === 'executing'

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [p.messages.length, p.pending])

  const orbState: OrbState =
    p.pending ? 'awaiting'
      : p.voiceState === 'listening' ? 'listening'
        : p.voiceState === 'transcribing' || busy ? 'processing'
          : p.voiceState === 'speaking' ? 'speaking'
            : p.phase === 'failed' ? 'error' : 'idle'

  const status =
    p.voiceState === 'listening' ? (p.pending ? 'Listening for permission reply…' : 'Listening…')
      : p.voiceState === 'transcribing' ? 'Transcribing…'
        : p.pending ? `Waiting for permission (${p.pending.code})`
          : p.phase === 'executing' ? p.step ?? 'Working…'
            : p.phase === 'understanding' ? 'Understanding…'
              : p.voiceState === 'speaking' ? 'Speaking' : null
  const problem = status ? null : p.error ?? p.voiceError

  const submit = () => {
    if (!input.trim()) return
    p.onSend(input)
    setInput('')
  }

  return (
    <div className="flex h-full flex-col">
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {p.messages.length === 0 ? (
          <Hero userName={p.userName} handsFree={p.handsFree} hotkey={p.hotkey} onPick={p.onSend} onJump={p.onJump} />
        ) : (
          <div className="space-y-3" role="log" aria-label="Conversation">
            {p.messages.map((m) => <Row key={m.id} m={m} />)}
          </div>
        )}
        {p.pending && <Confirm pending={p.pending} listening={p.voiceState === 'listening'} onApprove={p.onApprove} onDeny={p.onDeny} />}
      </div>

      {(status || problem) && (
        <div className="enter mx-5 mb-2 flex items-center gap-2.5 rounded-[12px] bg-card px-3.5 py-2.5" role="status" aria-live="polite">
          <span className="size-2 shrink-0 rounded-[2px]"
            style={{ background: problem ? 'var(--failed)' : p.pending ? 'var(--awaiting)' : 'var(--primary)' }} />
          <span className={cn('min-w-0 flex-1 truncate text-[12.5px] font-medium', problem ? 'text-failed' : 'text-muted')}>{status ?? problem}</span>
          {status ? (
            <Button variant="destructive" size="sm" className="h-7 px-2.5" onClick={p.onStop} aria-label="Stop Bot">
              <Square className="!size-3 fill-current" />Stop
            </Button>
          ) : (
            <Button variant="ghost" size="icon" className="size-7 rounded-[7px]" onClick={p.onDismissError} aria-label="Dismiss error"><X className="size-3.5" /></Button>
          )}
        </div>
      )}

      <div className="px-5 pb-4">
        <div className="surface-highlight flex items-end gap-2 rounded-[14px] bg-card p-1.5 pl-4 ring-1 ring-transparent transition-shadow focus-within:ring-primary/70">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
            rows={1}
            placeholder={p.pending ? `Say "confirm ${p.pending.code}" or type here…` : 'Ask Assissbot to operate apps, plan tasks, or check mail & calendar…'}
            aria-label="Message to Assissbot"
            className="max-h-32 min-h-[38px] w-full resize-none bg-transparent py-1.5 text-[13.5px] leading-6 text-foreground outline-none placeholder:text-faint"
          />
          {input.trim() ? (
            <Button size="icon" className="size-[38px] shrink-0 rounded-[10px]" onClick={submit} aria-label="Send message">
              <ArrowUp className="size-4" />
            </Button>
          ) : (
            <Orb
              state={orbState}
              amplitude={p.amplitude}
              size={38}
              onClick={p.onOrb}
              label={orbState === 'listening' ? 'Stop listening (say Stop Bot)' : orbState === 'processing' || orbState === 'speaking' ? 'Stop Bot' : `Talk to Bot (${p.hotkey || 'click to speak'})`}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function Hero({ userName, handsFree, hotkey, onPick, onJump }: {
  userName: string; handsFree: boolean; hotkey: string; onPick: (t: string) => void; onJump: (t: 'planner' | 'mail' | 'calendar' | 'vault') => void
}) {
  const now = new Date()
  const [unfinished, setUnfinished] = useState<Unfinished | null>(null)
  const [tasks, setTasks] = useState<PlannerTask[]>([])
  const [events, setEvents] = useState<CalendarEvent[]>([])

  useEffect(() => {
    void window.assissbot.unfinishedTask().then(setUnfinished)
    void window.assissbot.plannerList().then(setTasks)
    void window.assissbot.calendarList().then(setEvents)
  }, [])

  const keys = formatShortcutKeys(hotkey)
  const h = now.getHours()
  const greet = h >= 5 && h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
  const dateLine = now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  const nextMeetings = events.filter((e) => e.startAt >= Date.now() - 1800_000).slice(0, 3)
  const activeTasks = tasks.filter((t) => t.status !== 'done').slice(0, 3)

  return (
    <div className="enter space-y-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
          <span>{dateLine}</span>
          <span className="flex items-center gap-2 normal-case tracking-normal text-muted">
            {handsFree ? (
              <span className="flex items-center gap-1.5">
                <span className="pulse-bar size-1.5 rounded-[2px] bg-primary" aria-hidden />
                <span>“Hey Bot” · “Stop Bot”</span>
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <Mic className="size-3 text-faint" aria-hidden />
                <span>Hands-free off</span>
              </span>
            )}
            {keys.length > 0 && (
              <span className="flex items-center gap-1" aria-label={`Activation shortcut: ${keys.join(' plus ')}`}>
                {keys.map((k) => (
                  <kbd key={k} className="rounded-[6px] bg-primary px-1.5 py-0.5 font-sans text-[10.5px] font-semibold text-white">{k}</kbd>
                ))}
              </span>
            )}
          </span>
        </div>

        <h1 className="mt-3 font-[family-name:var(--font-editorial)] text-[34px] font-semibold leading-[1.08] tracking-[-0.02em]">
          {greet}{userName ? `, ${userName}` : ''}.
        </h1>
        <p className="mt-2 text-[13.5px] leading-6 text-muted">
          Tell me what you need — I'll operate apps, plan your day, and report back clearly.
        </p>
      </div>

      {unfinished && (
        <Card className="enter flex items-center gap-3 ring-1 ring-awaiting/50 p-3.5" role="region" aria-label="Unfinished task">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-awaiting/10">
            <History className="size-4 text-awaiting" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-awaiting">Unfinished</div>
            <div className="truncate text-[13px] font-medium">{unfinished.goal}</div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => { setUnfinished(null); onPick('forget it') }}>Forget</Button>
          <Button size="sm" onClick={() => { setUnfinished(null); onPick('continue') }}>Continue</Button>
        </Card>
      )}

      {/* Borderless tonal personal glance cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onJump('calendar')}
          className="surface-highlight pressable cursor-pointer rounded-[16px] bg-card p-4 text-left transition-colors hover:bg-raised"
          aria-label="Open upcoming meetings in Calendar"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
              <CalendarDays className="size-3.5 text-primary" aria-hidden />Upcoming Meetings
            </span>
            <span className="rounded-[6px] bg-primary/15 px-1.5 py-0.5 text-[11px] font-semibold text-primary">{nextMeetings.length}</span>
          </div>
          {nextMeetings.length === 0 ? (
            <div className="text-[12.5px] text-faint">No upcoming meetings synced.</div>
          ) : (
            <div className="space-y-1.5">
              {nextMeetings.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="truncate font-medium">{ev.title}</span>
                  <span className="shrink-0 tabular-nums text-faint">{new Date(ev.startAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              ))}
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => onJump('planner')}
          className="surface-highlight pressable cursor-pointer rounded-[16px] bg-card p-4 text-left transition-colors hover:bg-raised"
          aria-label="Open active tasks in Planner"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
              <BellRing className="size-3.5 text-primary" aria-hidden />Active Tasks
            </span>
            <span className="rounded-[6px] bg-primary/15 px-1.5 py-0.5 text-[11px] font-semibold text-primary">{activeTasks.length}</span>
          </div>
          {activeTasks.length === 0 ? (
            <div className="text-[12.5px] text-faint">Planner is clear.</div>
          ) : (
            <div className="space-y-1.5">
              {activeTasks.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="truncate font-medium">{t.title}</span>
                  <span className="shrink-0 rounded-[5px] bg-raised px-1.5 py-0.5 text-[10px] font-medium uppercase text-muted">{t.status.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </button>
      </div>

      <div>
        <SectionLabel>Try saying</SectionLabel>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {SUGGESTIONS.map(([Icon, tag, text]) => (
            <button key={text} type="button" onClick={() => onPick(text)}
              className="pressable group flex min-h-[82px] cursor-pointer flex-col justify-between rounded-[14px] bg-card p-3.5 text-left transition-colors hover:bg-raised">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">
                <Icon className="size-3.5 text-primary transition-transform group-hover:scale-110" aria-hidden />
                <span>{tag}</span>
              </div>
              <div className="mt-1.5 text-[12px] leading-[1.4] text-foreground/95">“{text}”</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function Row({ m }: { m: ChatMessage }) {
  if (m.role === 'user') {
    return (
      <div className="enter flex justify-end">
        <div className="selectable max-w-[85%] rounded-[12px] bg-raised px-3.5 py-2 text-[13.5px] leading-6">{m.text}</div>
      </div>
    )
  }
  if (m.role === 'assistant') {
    return (
      <div className="enter flex gap-2.5 pr-4">
        <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-[7px] bg-primary">
          <Mark size={12} onPrimary />
        </span>
        <p className="selectable whitespace-pre-wrap text-[13.5px] leading-6">{m.text}</p>
      </div>
    )
  }
  const suffix = m.status === 'unconfirmed' ? ' — not confirmed' : m.status === 'awaiting' ? ' — waiting for you' : m.status === 'blocked' ? ' — blocked by safety policy' : m.status === 'failed' ? ' — failed' : ''
  const [Icon, tone] =
    m.status === 'verified' ? [Check, 'text-verified']
      : m.status === 'failed' || m.status === 'blocked' ? [X, 'text-failed']
        : m.status === 'awaiting' || m.status === 'unconfirmed' ? [CircleDashed, 'text-awaiting']
          : [LoaderCircle, 'text-muted animate-spin']
  return (
    <div className="relative flex items-center gap-2 pl-[34px] text-[12.5px] text-faint before:absolute before:left-[11px] before:top-[-6px] before:h-[calc(100%+12px)] before:w-px before:bg-border/70">
      <span className="relative z-10 -ml-[32px] grid size-[20px] shrink-0 place-items-center rounded-[6px] bg-raised">
        <Icon className={cn('size-3', tone)} aria-hidden />
      </span>
      <span className={cn('truncate', m.status === 'running' && 'text-muted')}>{m.text}{suffix}</span>
    </div>
  )
}

function Confirm({ pending, listening, onApprove, onDeny }: { pending: PendingAuthorization; listening: boolean; onApprove: () => void; onDeny: () => void }) {
  return (
    <Card className="enter mt-4 ring-1 ring-awaiting/60 p-4" role="alertdialog" aria-live="assertive" aria-label="Needs your confirmation">
      <div className="flex items-center justify-between gap-2 text-[12px] font-medium text-awaiting">
        <span className="flex items-center gap-2"><TriangleAlert className="size-3.5" /> Needs your confirmation</span>
        <span className="flex items-center gap-1.5 text-[11px]">
          <span className={cn('size-1.5 rounded-[2px]', listening ? 'pulse-bar bg-verified' : 'bg-awaiting')} aria-hidden />
          {listening ? 'Listening for reply…' : 'Ready for reply'}
        </span>
      </div>
      <p className="mt-2.5 text-[14.5px] font-medium leading-6">{pending.headline}</p>
      {pending.details && <p className="selectable mt-1 break-words text-[12px] leading-5 text-faint">{pending.details}</p>}
      <p className="mt-2 text-[12px] leading-5 text-muted">{pending.reason} Nothing has happened yet — it runs only if you confirm, and only exactly as shown.</p>
      <p className="mt-1.5 text-[11.5px] text-faint">Say “confirm {pending.code}” or “no” to cancel.</p>
      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onDeny}>Don't do it</Button>
        <Button onClick={onApprove} autoFocus><Check />Confirm</Button>
      </div>
    </Card>
  )
}
