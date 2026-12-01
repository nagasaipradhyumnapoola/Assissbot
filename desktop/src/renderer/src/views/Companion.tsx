import { useEffect, useState } from 'react'
import { Square, TriangleAlert } from 'lucide-react'
import type { AgentPhase } from '@shared/types'
import { Mark } from '@/components/Mark'

/**
 * Floating companion — a Dynamic-Island-style pill at the top of the screen, shown while
 * Assissbot works and its main window isn't in front. Always offers STOP.
 */
export function Companion() {
  const [phase, setPhase] = useState<AgentPhase>('idle')
  const [text, setText] = useState('Ready')
  const [last, setLast] = useState<string | null>(null)

  useEffect(() => window.assissbot.onEvent((e) => {
    if (e.type === 'phase') {
      setPhase(e.phase)
      setText(e.phase === 'executing' ? e.step ?? 'Working…' : e.phase === 'understanding' ? 'Understanding…' : e.phase === 'awaiting' ? 'Needs your confirmation' : 'Done')
    }
    if (e.type === 'tool' && e.status === 'verified' && e.detail) setLast(e.detail.replace('SCREEN AFTER ACTION: ', ''))
    if (e.type === 'reply') { setText(e.text); setLast(null) }
    if (e.type === 'error') setText(e.message)
  }), [])

  const [voice, setVoice] = useState('idle')
  useEffect(() => window.assissbot.onVoiceState((s) => {
    setVoice(s)
    if (s === 'listening') setText('Listening — say your request')
    if (s === 'transcribing') setText('Got it…')
  }), [])

  const busy = phase === 'understanding' || phase === 'executing' || voice === 'listening' || voice === 'transcribing'
  return (
    <div className="flex h-screen items-start justify-center bg-transparent p-1">
      <div className="enter flex h-[60px] w-full items-center gap-3 rounded-full border border-[#27272a] bg-black px-2.5 text-white shadow-2xl">
        <button type="button" onClick={() => window.assissbot.openMain()} aria-label="Open Assissbot"
          className="pressable relative grid size-10 shrink-0 cursor-default place-items-center rounded-full bg-white">
          {busy && <span className="absolute size-12 rounded-full border-[1.5px] border-transparent border-t-white" style={{ animation: 'spin-linear 1.1s linear infinite' }} />}
          <img src={new URL('../assets/mark.png', import.meta.url).href} alt="" className="h-[18px] invert" />
        </button>
        <div className="min-w-0 flex-1" role="status" aria-live="polite">
          <div className="flex items-center gap-1.5 truncate text-[13px] font-medium">
            {phase === 'awaiting' && <TriangleAlert className="size-3.5 shrink-0 text-[#ffb020]" />}
            <span className="truncate">{text}</span>
          </div>
          {last && <div className="truncate text-[11.5px] text-[#a1a1aa]">{last}</div>}
        </div>
        {busy || phase === 'awaiting' ? (
          <button type="button" onClick={() => window.assissbot.stop()} aria-label="Stop Assissbot"
            className="pressable grid h-10 shrink-0 cursor-default place-items-center rounded-full bg-[#ff453a] px-4 text-[12.5px] font-medium">
            <span className="flex items-center gap-1.5"><Square className="size-3 fill-current" />Stop</span>
          </button>
        ) : (
          <button type="button" onClick={() => window.assissbot.hideCompanion()} aria-label="Hide"
            className="pressable h-10 shrink-0 cursor-default rounded-full px-3 text-[12.5px] text-[#a1a1aa] hover:text-white">Hide</button>
        )}
      </div>
      <span className="hidden"><Mark /></span>
    </div>
  )
}
