import { useEffect, useRef, useState } from 'react'
import { AppWindow, ArrowUp, BellRing, Check, CircleDashed, Eye, GraduationCap, Globe, History, LoaderCircle, Mic, ScanText, Square, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import type { AgentPhase, ChatMessage, PendingAuthorization } from '@shared/types'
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
}

const SUGGESTIONS: [LucideIcon, string, string][] = [
  [AppWindow, 'Apps', 'Open Notepad and write a shopping list'],
  [Eye, 'Screen', "What's on my screen right now?"],
  [ScanText, 'Camera', 'Read this letter'],
  [Globe, 'Web', 'Search the web for train tickets to Hyderabad'],
  [GraduationCap, 'Teach', 'Watch me as morning news'],
  [BellRing, 'Reminder', 'Remind me to submit my assignment at 5 pm']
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
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-2">
        {p.messages.length === 0 ? <Hero userName={p.userName} handsFree={p.handsFree} hotkey={p.hotkey} onPick={p.onSend} /> : (
          <div className="space-y-3" role="log" aria-label="Conversation">
            {p.messages.map((m) => <Row key={m.id} m={m} />)}
          </div>
        )}
        {p.pending && <Confirm pending={p.pending} onApprove={p.onApprove} onDeny={p.onDeny} />}
      </div>

      {(status || problem) && (
        <div className="enter flex items-center gap-2 px-4 pb-2" role="status" aria-live="polite">
          <span className="size-2 shrink-0 rounded-full"
            style={{ background: problem ? 'var(--failed)' : p.pending ? 'var(--awaiting)' : 'var(--foreground)' }} />
          <span className={cn('min-w-0 flex-1 truncate text-[13px]', problem ? 'text-failed' : 'text-muted')}>{status ?? problem}</span>
          {status ? (
            <Button variant="destructive" size="sm" onClick={p.onStop} aria-label="Stop Assissbot"><Square className="fill-current" />Stop</Button>
          ) : (
            <Button variant="ghost" size="icon" className="size-8" onClick={p.onDismissError} aria-label="Dismiss"><X /></Button>
          )}
        </div>
      )}

      <div className="flex items-end gap-2 px-4 pb-20">
        <div className="flex min-h-[52px] flex-1 items-center rounded-[18px] border border-border bg-card px-4 py-3 focus-within:border-foreground transition-colors">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
            rows={1}
            placeholder="Ask or tell Assissbot…"
            aria-label="Message to Assissbot"
            className="max-h-32 w-full resize-none bg-transparent text-[14px] leading-6 text-foreground outline-none placeholder:text-faint"
          />
        </div>
        {input.trim() ? (
          <Button size="icon" className="size-[52px] rounded-full" onClick={submit} aria-label="Send"><ArrowUp className="!size-5" /></Button>
        ) : (
          <div className="-m-[14px]">
            <Orb state={orbState} amplitude={p.amplitude} onClick={p.onOrb}
              label={orbState === 'listening' ? 'Stop listening' : orbState === 'processing' || orbState === 'speaking' ? 'Stop Assissbot' : 'Talk to Assissbot (Ctrl+Shift+Space)'} />
          </div>
        )}
      </div>
    </div>
  )
}

function Hero({ userName, handsFree, hotkey, onPick }: { userName: string; handsFree: boolean; hotkey: string; onPick: (t: string) => void }) {
  const now = new Date()
  const [unfinished, setUnfinished] = useState<Unfinished | null>(null)
  useEffect(() => { void window.assissbot.unfinishedTask().then(setUnfinished) }, [])
  const keys = hotkey.replace(/Control/g, 'Ctrl').split('+').filter(Boolean)
  const h = now.getHours()
  const greet = h >= 5 && h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <div className="enter space-y-6 pt-2">
      <Card className="p-5">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-1.5">
            <span className="font-[family-name:var(--font-display)] text-[40px] font-semibold leading-none tracking-[-0.04em]">
              {now.toLocaleDateString(undefined, { weekday: 'short' })}
            </span>
            <span className="mt-1 size-2 rounded-full bg-stop" />
          </div>
          <div className="text-right text-[12.5px] leading-5">
            <div className="text-muted">{now.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}</div>
            <div className="text-faint">{now.getFullYear()}</div>
          </div>
        </div>
        <p className="mt-5 text-[19px] font-medium leading-7 tracking-[-0.02em]">
          {greet}{userName ? `, ${userName}` : ''}.{' '}
          <span className="text-faint">Say what you need. I'll do it on this PC, check it worked, and tell you.</span>
        </p>
        <div className="mt-5 flex items-center gap-2.5 border-t border-border pt-4 text-[12.5px] text-muted">
          {handsFree ? (
            <>
              <span className="relative grid size-5 place-items-center" aria-hidden>
                <span className="absolute size-2 animate-ping rounded-full bg-verified opacity-60" />
                <span className="size-2 rounded-full bg-verified" />
              </span>
              <span>Listening for <span className="text-foreground">“Hey Assissbot”</span></span>
            </>
          ) : (
            <><Mic className="size-4 text-faint" aria-hidden /><span>Hands-free is off</span></>
          )}
          <span className="ml-auto flex items-center gap-1" aria-label={`Push to talk: ${keys.join(' plus ')}`}>
            {keys.map((k) => <kbd key={k} className="rounded-[6px] border border-border bg-raised px-1.5 py-0.5 font-sans text-[11px] text-muted">{k}</kbd>)}
          </span>
        </div>
      </Card>
      {unfinished && (
        <Card className="enter flex items-center gap-3 p-4" role="region" aria-label="Unfinished task">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-raised"><History className="size-4 text-awaiting" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-awaiting">Unfinished</div>
            <div className="truncate text-[13.5px]">{unfinished.goal}</div>
            <div className="text-[12px] text-faint">{unfinished.steps ? `${unfinished.steps} step${unfinished.steps === 1 ? '' : 's'} done` : 'Not started'} · say “continue” or “forget it”</div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => { setUnfinished(null); onPick('forget it') }}>Forget</Button>
          <Button size="sm" onClick={() => { setUnfinished(null); onPick('continue') }}>Continue</Button>
        </Card>
      )}
      <div>
        <SectionLabel>Try saying</SectionLabel>
        <div className="grid grid-cols-2 gap-2.5">
          {SUGGESTIONS.map(([Icon, tag, text]) => (
            <button key={text} type="button" onClick={() => onPick(text)}
              className="pressable group min-h-[96px] cursor-default rounded-[18px] border border-border bg-card p-3.5 text-left hover:bg-raised transition-colors">
              <div className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
                <Icon className="size-3.5 transition-colors group-hover:text-foreground" aria-hidden />{tag}
              </div>
              <div className="mt-2 text-[13px] leading-5">“{text}”</div>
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
        <div className="selectable max-w-[85%] rounded-[18px] rounded-br-[6px] border border-border bg-raised px-3.5 py-2.5 text-[14px] leading-6">{m.text}</div>
      </div>
    )
  }
  if (m.role === 'assistant') {
    return (
      <div className="enter flex gap-2.5 pr-6">
        <span className="mt-1 grid size-[22px] shrink-0 place-items-center rounded-full bg-primary">
          <Mark size={11} onPrimary />
        </span>
        <p className="selectable whitespace-pre-wrap text-[14px] leading-6">{m.text}</p>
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
    <div className="relative flex items-center gap-2 pl-[30px] text-[12.5px] text-faint before:absolute before:left-[10px] before:top-[-8px] before:h-[calc(100%+16px)] before:w-px before:bg-border">
      <span className="relative z-10 -ml-[26px] grid size-[22px] shrink-0 place-items-center rounded-full border border-border bg-background">
        <Icon className={cn('size-3', tone)} aria-hidden />
      </span>
      <span className={cn('truncate', m.status === 'running' && 'text-muted')}>{m.text}{suffix}</span>
    </div>
  )
}

function Confirm({ pending, onApprove, onDeny }: { pending: PendingAuthorization; onApprove: () => void; onDeny: () => void }) {
  return (
    <Card className="enter mt-4 p-5" role="alertdialog" aria-live="assertive" aria-label="Needs your confirmation">
      <div className="flex items-center gap-2 text-[12px] font-medium text-awaiting">
        <TriangleAlert className="size-3.5" /> Needs your confirmation
      </div>
      <p className="mt-3 text-[15px] font-medium leading-6">{pending.headline}</p>
      {pending.details && <p className="selectable mt-1.5 break-words text-[12px] leading-5 text-faint">{pending.details}</p>}
      <p className="mt-2 text-[12px] leading-5 text-muted">{pending.reason} Nothing has happened yet — it runs only if you confirm, and only exactly as shown.</p>
      <p className="mt-2 text-[12px] text-faint">Or say “confirm {pending.code}”. Say “no” to cancel.</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onDeny}>Don't do it</Button>
        <Button onClick={onApprove}><Check />Confirm</Button>
      </div>
    </Card>
  )
}
