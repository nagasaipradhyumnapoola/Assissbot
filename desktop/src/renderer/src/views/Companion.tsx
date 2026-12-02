import { useEffect, useState } from 'react'
import { LoaderCircle, Square, TriangleAlert } from 'lucide-react'
import type { AgentPhase } from '@shared/types'
import { Mark } from '@/components/Mark'
import { applyTheme, cn } from '@/lib/utils'

/**
 * Floating companion HUD — shown while Assissbot works and its main window isn't in front.
 * Uses the same rectangular geometry (rounded-[14px] / rounded-[10px]) as the main window.
 */
export function Companion() {
  const [phase, setPhase] = useState<AgentPhase>('idle')
  const [text, setText] = useState('Ready')
  const [last, setLast] = useState<string | null>(null)
  const [voice, setVoice] = useState('idle')

  useEffect(() => {
    void window.assissbot.getSettings().then((s) => applyTheme(s.theme))
    return window.assissbot.onSettingsChanged((s) => applyTheme(s.theme))
  }, [])

  useEffect(() => window.assissbot.onEvent((e) => {
    if (e.type === 'phase') {
      setPhase(e.phase)
      setText(e.phase === 'executing' ? e.step ?? 'Working…' : e.phase === 'understanding' ? 'Understanding…' : e.phase === 'awaiting' ? 'Needs your confirmation' : 'Done')
    }
    if (e.type === 'tool' && e.status === 'verified' && e.detail) setLast(e.detail.replace('SCREEN AFTER ACTION: ', ''))
    if (e.type === 'reply') { setText(e.text); setLast(null) }
    if (e.type === 'error') setText(e.message)
  }), [])

  useEffect(() => window.assissbot.onVoiceState((s) => {
    setVoice(s)
    if (s === 'listening') setText('Listening — say your request')
    if (s === 'transcribing') setText('Got it…')
  }), [])

  const busy = phase === 'understanding' || phase === 'executing' || voice === 'listening' || voice === 'transcribing'
  const borderTone =
    phase === 'awaiting' ? 'border-awaiting/70'
      : phase === 'failed' ? 'border-failed/70'
        : busy ? 'border-foreground/40'
          : 'border-border'

  return (
    <div className="flex h-screen items-start justify-center bg-transparent p-1.5">
      <div className={cn(
        'enter surface-highlight flex h-[56px] w-full items-center gap-2.5 rounded-[14px] bg-card/95 px-2 text-foreground shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-xl',
        phase === 'awaiting' ? 'ring-1 ring-awaiting' : phase === 'failed' ? 'ring-1 ring-failed' : ''
      )}>
        <button
          type="button"
          onClick={() => window.assissbot.openMain()}
          aria-label="Open Assissbot"
          className="pressable relative grid size-9 shrink-0 cursor-default place-items-center rounded-[10px] bg-primary text-primary-foreground"
        >
          {busy ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
          ) : (
            <Mark size={16} onPrimary />
          )}
        </button>

        <div className="min-w-0 flex-1" role="status" aria-live="polite">
          <div className="flex items-center gap-1.5 truncate text-[13px] font-medium">
            {phase === 'awaiting' && <TriangleAlert className="size-3.5 shrink-0 text-awaiting" />}
            {voice === 'listening' && <span className="pulse-bar size-1.5 shrink-0 rounded-[2px] bg-verified" aria-hidden />}
            <span className="truncate">{text}</span>
          </div>
          {last && <div className="truncate text-[11.5px] text-muted">{last}</div>}
        </div>

        {busy || phase === 'awaiting' ? (
          <button
            type="button"
            onClick={() => window.assissbot.stop()}
            aria-label="Stop Assissbot"
            className="pressable flex h-9 shrink-0 cursor-default items-center gap-1.5 rounded-[10px] bg-stop px-3.5 text-[12.5px] font-medium text-white hover:opacity-90"
          >
            <Square className="size-3 fill-current" />Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={() => window.assissbot.hideCompanion()}
            aria-label="Hide"
            className="pressable h-9 shrink-0 cursor-pointer rounded-[10px] bg-raised px-3 text-[12px] font-medium text-muted hover:text-foreground"
          >
            Hide
          </button>
        )}
      </div>
    </div>
  )
}
