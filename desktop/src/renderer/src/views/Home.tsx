import { useEffect, useRef, useState } from 'react'
import {
  AppWindow, ArrowUp, BellRing, CalendarDays, Check, CircleDashed, Eye, FolderOpen,
  GraduationCap, History, LoaderCircle, Mail, Mic, ScanText, Square, TriangleAlert, X, type LucideIcon
} from 'lucide-react'
import type { AgentPhase, CalendarEvent, ChatMessage, PendingAuthorization, PlannerTask } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Card, SectionLabel } from '@/components/ui/card'
import { Orb, type OrbState } from '@/components/Orb'
import { Mark } from '@/components/Mark'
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
    p.voiceState === 'listening' ? 'Listening…'
      : p.voiceState === 'transcribing' ? 'Transcribing…'
        : p.pending ? 'Waiting for your confirmation'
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
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {p.messages.length === 0 ? (
          <Hero userName={p.userName} handsFree={p.handsFree} hotkey={p.hotkey} onPick={p.onSend} onJump={p.onJump} />
        ) : (
          <div className="space-y-3" role="log" aria-label="Conversation">
            {p.messages.map((m) => <Row key={m.id} m={m} />)}
          </div>
        )}
        {p.pending && <Confirm pending={p.pending} onApprove={p.onApprove} onDeny={p.onDeny} />}
      </div>

      {(status || problem) && (
        <div className="enter mx-5 mb-2 flex items-center gap-2.5 rounded-[10px] border border-border bg-card px-3 py-2" role="status" aria-live="polite">
          <span className="size-2 shrink-0 rounded-[2px]"
            style={{ background: problem ? 'var(--failed)' : p.pending ? 'var(--awaiting)' : 'var(--foreground)' }} />
          <span className={cn('min-w-0 flex-1 truncate text-[12.5px] font-medium', problem ? 'text-failed' : 'text-muted')}>{status ?? problem}</span>
          {status ? (
            <Button variant="destructive" size="sm" className="h-7 px-2.5" onClick={p.onStop} aria-label="Stop Assissbot">
              <Square className="!size-3 fill-current" />Stop
            </Button>
          ) : (
            <Button variant="ghost" size="icon" className="size-7 rounded-[7px]" onClick={p.onDismissError} aria-label="Dismiss"><X className="size-3.5" /></Button>
          )}
        </div>
      )}

      <div className="px-5 pb-4">
        <div className="surface-highlight flex items-end gap-2 rounded-[12px] border border-border bg-card p-1.5 pl-3.5 transition-colors focus-within:border-foreground/60">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
            rows={1}
            placeholder="Ask Assissbot to operate apps, check mail/calendar, or plan tasks…"
            aria-label="Message to Assissbot"
            className="max-h-32 min-h-[38px] w-full resize-none bg-transparent py-1.5 text-[13.5px] leading-6 text-foreground outline-none placeholder:text-faint"
          />
          {input.trim() ? (
            <Button size="icon" className="size-[38px] shrink-0 rounded-[10px] bg-accent text-accent-foreground" onClick={submit} aria-label="Send">
              <ArrowUp className="size-4" />
            </Button>
          ) : (
            <Orb
              state={orbState}
              amplitude={p.amplitude}
              size={38}
              onClick={p.onOrb}
              label={orbState === 'listening' ? 'Stop listening' : orbState === 'processing' || orbState === 'speaking' ? 'Stop Assissbot' : 'Talk to Assissbot (Ctrl+Shift+Space)'}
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

  const keys = hotkey.replace(/Control/g, 'Ctrl').split('+').filter(Boolean)
  const h = now.getHours()
  const greet = h >= 5 && h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
  const dateLine = now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  const nextMeetings = events.filter((e) => e.startAt >= Date.now() - 1800_000).slice(0, 3)
  const activeTasks = tasks.filter((t) => t.status !== 'done').slice(0, 3)

  return (
    <div className="enter space-y-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
          <span>{dateLine}</span>
          <span className="flex items-center gap-1.5 normal-case tracking-normal text-muted">
            {handsFree ? (
              <>
                <span className="pulse-bar size-1.5 rounded-[2px] bg-verified" aria-hidden />
                <span>“Hey Assissbot”</span>
              </>
            ) : (
              <>
                <Mic className="size-3 text-faint" aria-hidden />
                <span>Hands-free off</span>
              </>
            )}
            <span className="ml-1 flex items-center gap-1" aria-label={`Push to talk: ${keys.join(' plus ')}`}>
              {keys.map((k) => (
                <kbd key={k} className="rounded-[5px] border border-border bg-raised px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-muted">{k}</kbd>
              ))}
            </span>
          </span>
        </div>

        <h1 className="mt-3 font-[family-name:var(--font-display)] text-[26px] font-semibold leading-[1.15] tracking-[-0.035em]">
          {greet}{userName ? `, ${userName}` : ''}.
        </h1>
        <p className="mt-1 text-[13.5px] leading-6 text-muted">
          Right-side assistant workspace — operate apps, plan tasks, sync Google Calendar & Mail, and verify every step.
        </p>
      </div>

      {unfinished && (
        <Card className="enter flex items-center gap-3 border-awaiting/40 p-3.5" role="region" aria-label="Unfinished task">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-awaiting/30 bg-awaiting/10">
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

      {/* Live personal glance: Upcoming Meetings + Active Tasks */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="surface-highlight rounded-[12px] border border-border bg-card p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
              <CalendarDays className="size-3.5 text-accent" />Upcoming Meetings
            </span>
            <button type="button" onClick={() => onJump('calendar')} className="text-[11px] text-muted hover:text-foreground">Open</button>
          </div>
          {nextMeetings.length === 0 ? (
            <div className="text-[12px] text-faint">No upcoming meetings synced yet.</div>
          ) : (
            <div className="space-y-1.5">
              {nextMeetings.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="truncate font-medium">{ev.title}</span>
                  <span className="shrink-0 tabular-nums text-faint">{new Date(ev.startAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="surface-highlight rounded-[12px] border border-border bg-card p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
              <BellRing className="size-3.5 text-awaiting" />Due & Active Tasks
            </span>
            <button type="button" onClick={() => onJump('planner')} className="text-[11px] text-muted hover:text-foreground">Board</button>
          </div>
          {activeTasks.length === 0 ? (
            <div className="text-[12px] text-faint">Planner is clear. Add a task or sync mail.</div>
          ) : (
            <div className="space-y-1.5">
              {activeTasks.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="truncate font-medium">{t.title}</span>
                  <span className="shrink-0 rounded-[4px] border border-border bg-raised px-1.5 py-0.5 text-[10px] uppercase text-muted">{t.status.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick jump bar */}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => onJump('planner')}><BellRing className="size-3.5" />Planner</Button>
        <Button variant="secondary" size="sm" onClick={() => onJump('mail')}><Mail className="size-3.5" />Mail</Button>
        <Button variant="secondary" size="sm" onClick={() => onJump('calendar')}><CalendarDays className="size-3.5" />Calendar</Button>
        <Button variant="secondary" size="sm" onClick={() => onJump('vault')}><FolderOpen className="size-3.5" />Personal Vault</Button>
      </div>

      <div>
        <SectionLabel>Try saying</SectionLabel>
        <div className="surface-highlight grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-border bg-border sm:grid-cols-3">
          {SUGGESTIONS.map(([Icon, tag, text]) => (
            <button key={text} type="button" onClick={() => onPick(text)}
              className="group flex min-h-[78px] cursor-default flex-col justify-between bg-card p-3 text-left transition-colors hover:bg-raised active:opacity-90">
              <div className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
                <Icon className="size-3.5 transition-colors group-hover:text-foreground" aria-hidden />
                <span>{tag}</span>
              </div>
              <div className="mt-1.5 text-[12px] leading-[1.35] text-foreground/90">“{text}”</div>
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
        <div className="selectable max-w-[85%] rounded-[12px] border border-border bg-raised px-3.5 py-2 text-[13.5px] leading-6">{m.text}</div>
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
    <div className="relative flex items-center gap-2 pl-[34px] text-[12.5px] text-faint before:absolute before:left-[11px] before:top-[-6px] before:h-[calc(100%+12px)] before:w-px before:bg-border">
      <span className="relative z-10 -ml-[32px] grid size-[20px] shrink-0 place-items-center rounded-[6px] border border-border bg-background">
        <Icon className={cn('size-3', tone)} aria-hidden />
      </span>
      <span className={cn('truncate', m.status === 'running' && 'text-muted')}>{m.text}{suffix}</span>
    </div>
  )
}

function Confirm({ pending, onApprove, onDeny }: { pending: PendingAuthorization; onApprove: () => void; onDeny: () => void }) {
  return (
    <Card className="enter mt-4 border-awaiting/40 p-4" role="alertdialog" aria-live="assertive" aria-label="Needs your confirmation">
      <div className="flex items-center gap-2 text-[12px] font-medium text-awaiting">
        <TriangleAlert className="size-3.5" /> Needs your confirmation
      </div>
      <p className="mt-2.5 text-[14.5px] font-medium leading-6">{pending.headline}</p>
      {pending.details && <p className="selectable mt-1 break-words text-[12px] leading-5 text-faint">{pending.details}</p>}
      <p className="mt-2 text-[12px] leading-5 text-muted">{pending.reason} Nothing has happened yet — it runs only if you confirm, and only exactly as shown.</p>
      <p className="mt-1.5 text-[11.5px] text-faint">Or say “confirm {pending.code}”. Say “no” to cancel.</p>
      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onDeny}>Don't do it</Button>
        <Button onClick={onApprove}><Check />Confirm</Button>
      </div>
    </Card>
  )
}
