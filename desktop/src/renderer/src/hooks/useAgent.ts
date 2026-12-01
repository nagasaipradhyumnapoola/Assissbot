import { useEffect, useRef, useState } from 'react'
import { spokenAnswer } from '@shared/voice'
import type { AgentPhase, ChatMessage, PendingAuthorization } from '@shared/types'

let counter = 0


const id = () => `${Date.now()}-${counter++}`

/** Mirrors the agent runtime's REAL events — no simulated progress. */
export function useAgent(onReply?: (text: string) => void) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [phase, setPhase] = useState<AgentPhase>('idle')
  const [step, setStep] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingAuthorization | null>(null)
  const [error, setError] = useState<string | null>(null)
  const replyRef = useRef(onReply)
  replyRef.current = onReply

  useEffect(() => window.assissbot.onEvent((e) => {
    switch (e.type) {
      case 'phase':
        setPhase(e.phase); setStep(e.phase === 'executing' ? e.step ?? null : null)
        break
      case 'tool':
        setMessages((m) => {
          // Update the running row for the same step instead of appending duplicates.
          const idx = [...m].reverse().findIndex((x) => x.role === 'step' && x.text === e.label && x.status === 'running')
          if (idx >= 0 && e.status !== 'running') {
            const real = m.length - 1 - idx
            const next = [...m]
            next[real] = { ...next[real], status: e.status, text: e.label }
            return next
          }
          return [...m, { id: id(), role: 'step', text: e.label, status: e.status, at: Date.now() }]
        })
        break
      case 'authorization':
        setPending(e.pending)
        break
      case 'reply':
        setMessages((m) => [...m, { id: id(), role: 'assistant', text: e.text, at: Date.now() }])
        replyRef.current?.(e.text)
        break
      case 'error':
        setError(e.message)
        break
      case 'stopped':
        setPending(null); setStep(null)
        setMessages((m) => [...m, { id: id(), role: 'assistant', text: 'Stopped.', at: Date.now() }])
        break
    }
  }), [])

  const approve = () => { if (pending) { void window.assissbot.approve(pending.signature); setPending(null) } }
  const deny = () => { if (pending) { void window.assissbot.deny(); setPending(null) } }
  const send = (text: string) => {
    const t = text.trim()
    if (!t) return
    setError(null)
    // Spoken/typed answers to a pending confirmation card (whole-utterance match only).
    if (pending) {
      const n = t.toLowerCase().replace(/[.!?,।]+/g, '').trim()
      // Approving by voice needs the card's two-digit code ("confirm 47"), so background audio
      // saying "yes" can never approve anything. Declining is always one word.
      const answer = spokenAnswer(t, pending.code)
      if (answer === 'approve') {
        setMessages((m) => [...m, { id: id(), role: 'user', text: t, at: Date.now() }])
        approve()
        return
      }
      if (answer === 'wrong-code') {
        // A wrong code cancels — no retries, so a code can't be guessed.
        setMessages((m) => [...m, { id: id(), role: 'user', text: t, at: Date.now() },
          { id: id(), role: 'assistant', text: "That code didn't match, so I cancelled it to be safe. Ask again if you still want it.", at: Date.now() }])
        deny()
        return
      }
      if (/^(no|nope|nahi|nahin|cancel|don't|dont|don't do it|stop|vaddu|venda|illai|nako)$/.test(n)) {
        setMessages((m) => [...m, { id: id(), role: 'user', text: t, at: Date.now() }])
        deny()
        return
      }
    }
    setMessages((m) => [...m, { id: id(), role: 'user', text: t, at: Date.now() }])
    void window.assissbot.send(t)
  }
  const stop = () => { void window.assissbot.stop(); setPending(null) }
  const reset = () => { void window.assissbot.reset(); setMessages([]); setPending(null); setError(null); setPhase('idle') }

  return { messages, phase, step, pending, error, setError, send, approve, deny, stop, reset }
}
