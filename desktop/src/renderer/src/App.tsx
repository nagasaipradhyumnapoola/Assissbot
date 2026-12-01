import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity as ActivityIcon, House, Plus, Settings as SettingsIcon } from 'lucide-react'
import type { SettingsView } from '@shared/types'
import { Home } from '@/views/Home'
import { Activity } from '@/views/Activity'
import { Settings } from '@/views/Settings'
import { Onboarding } from '@/views/Onboarding'
import { Mark } from '@/components/Mark'
import { StatusPill } from '@/components/ui/badge'
import { useAgent } from '@/hooks/useAgent'
import { useVoice } from '@/hooks/useVoice'
import { cn } from '@/lib/utils'
import { earcon } from '@/lib/earcon'
import { serveCameraRequests } from '@/lib/camera'

type Tab = 'home' | 'activity' | 'settings'

function applyTheme(theme: SettingsView['theme']) {
  const root = document.documentElement
  root.classList.toggle('dark', theme !== 'light')
  root.classList.toggle('contrast', theme === 'contrast')
}

export default function App() {
  const [settings, setSettings] = useState<SettingsView | null>(null)
  const [tab, setTab] = useState<Tab>('home')
  const settingsRef = useRef<SettingsView | null>(null)
  settingsRef.current = settings

  useEffect(() => { void window.assissbot.getSettings().then((s) => { setSettings(s); applyTheme(s.theme) }) }, [])
  useEffect(() => { if (settings) applyTheme(settings.theme) }, [settings?.theme])

  const voice = useVoice({
    onTranscript: (t) => { earcon.heard(); agent.send(t) },
    speechRate: settings?.speechRate ?? 1,
    engine: settings?.voiceEngine ?? 'auto',
    language: settings?.voiceLanguage ?? 'auto'
  })
  const pendingRef = useRef<import('@shared/types').PendingAuthorization | null>(null)
  const lastReplyRef = useRef('')
  const agent = useAgent((reply) => {
    lastReplyRef.current = reply
    const s = settingsRef.current
    const handsFree = !!s?.handsFree || s?.mode === 'accessibility'
    if (!s?.speakReplies && !handsFree) return
    // A confirmation is always read out in full, so it can be answered without looking.
    const p = pendingRef.current
    void voice.speak(p ? `${reply} To confirm: ${p.headline}. Say: confirm ${p.code.split('').join(' ')}. Or say no.` : reply)
  })
  pendingRef.current = agent.pending

  const startListening = useCallback(() => { earcon.listening(); void voice.start() }, [voice.start])

  // Wake word / hotkey → listen (works with the window hidden). Spoken "stop" → stop everything.
  useEffect(() => window.assissbot.onVoiceTrigger((p) => { if (p?.source !== 'wake') setTab('home'); startListening() }), [startListening])
  useEffect(() => window.assissbot.onVoiceStop(() => { voice.stopSpeaking(); voice.stopListening(); earcon.stopped() }), [voice])

  // Let the companion pill mirror listening/speaking while the window is hidden.
  useEffect(() => { void window.assissbot.reportVoiceState(voice.state) }, [voice.state])

  // Conversation flow: after Assissbot asks something (or needs a yes/no), listen automatically.
  const prevVoice = useRef(voice.state)
  useEffect(() => {
    const was = prevVoice.current
    prevVoice.current = voice.state
    const s = settingsRef.current
    if (!s?.handsFree || was !== 'speaking' || voice.state !== 'idle') return
    if (agent.pending || lastReplyRef.current.trim().endsWith('?')) startListening()
  }, [voice.state, agent.pending, startListening])

  // Problems are spoken too — a blind user must hear failures, not just see them.
  useEffect(() => {
    const s = settingsRef.current
    if (agent.error && (s?.handsFree || s?.mode === 'accessibility')) void voice.speak(agent.error)
  }, [agent.error])

  // Spoken "ready" so a blind user knows Assissbot is running.
  const announced = useRef(false)
  useEffect(() => {
    if (!settings || announced.current || !settings.onboarded) return
    announced.current = true
    if (settings.mode === 'accessibility' || settings.handsFree) {
      void voice.speak(settings.handsFree ? 'Assissbot is ready. Say "Hey Assissbot" any time.' : 'Assissbot is ready.')
    }
  }, [settings])

  // Document reading: the main process asks this window for one camera frame (shutter = short tone).
  useEffect(() => serveCameraRequests(() => earcon.heard()), [])

  // Accessibility narration → speak, never over the user.
  useEffect(() => window.assissbot.onNarration((n) => {
    if (voice.state === 'listening' || voice.state === 'transcribing') return
    void voice.speak(n.text, { localOnly: !!n.local })
  }), [voice.state, voice.speak])

  const onOrb = useCallback(() => {
    if (voice.state === 'listening') return voice.stopListening()
    if (agent.phase === 'understanding' || agent.phase === 'executing' || voice.state === 'speaking') {
      agent.stop(); voice.stopSpeaking(); return
    }
    startListening()
  }, [voice, agent, startListening])

  const stopAll = () => { agent.stop(); voice.stopSpeaking(); voice.stopListening() }

  // Esc = universal stop.
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') stopAll() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  if (!settings) return <div className="grid h-full place-items-center"><Mark size={40} /></div>
  if (!settings.onboarded) return <Onboarding settings={settings} onDone={setSettings} speak={(t) => void voice.speak(t)} />

  return (
    <div className="relative flex h-full flex-col">
      {/* Title bar (drag region; native window buttons sit at the right). */}
      <header className="drag flex h-10 shrink-0 items-center gap-2 pl-4 pr-[150px]">
        <Mark size={15} />
        <span className="text-[13px] font-semibold tracking-[-0.01em]">Assissbot</span>
        <StatusPill dot={settings.mode === 'accessibility' ? 'var(--verified)' : undefined} className="no-drag ml-1">
          {settings.provider === 'sarvam' ? 'Sarvam' : 'FreeLLMAPI'}{settings.mode === 'accessibility' ? ' · Accessibility' : ''}
        </StatusPill>
        {tab === 'home' && agent.messages.length > 0 && (
          <button type="button" onClick={agent.reset} aria-label="New conversation"
            className="no-drag pressable ml-auto grid size-7 cursor-default place-items-center rounded-[8px] text-muted hover:bg-raised hover:text-foreground">
            <Plus className="size-4" />
          </button>
        )}
      </header>

      <main className="min-h-0 flex-1">
        {tab === 'home' && (
          <Home
            userName={settings.userName} handsFree={settings.handsFree} hotkey={settings.hotkey}
            messages={agent.messages} phase={agent.phase} step={agent.step}
            pending={agent.pending} error={agent.error} voiceState={voice.state} voiceError={voice.error}
            amplitude={voice.amplitude} onSend={agent.send} onOrb={onOrb} onStop={stopAll}
            onApprove={agent.approve} onDeny={agent.deny}
            onDismissError={() => { agent.setError(null); voice.setError(null) }}
          />
        )}
        {tab === 'activity' && <Activity />}
        {tab === 'settings' && <Settings settings={settings} onChange={setSettings} />}
      </main>

      {/* Floating pill navigation */}
      <nav className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-card/95 p-1 backdrop-blur" aria-label="Sections">
        {([['home', House, 'Home'], ['activity', ActivityIcon, 'Activity'], ['settings', SettingsIcon, 'Settings']] as const).map(([id, Icon, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined} aria-label={label}
            className={cn('pressable flex h-9 cursor-default items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-colors',
              tab === id ? 'bg-raised text-foreground' : 'text-faint hover:text-foreground')}>
            <Icon className="size-4" />{tab === id && label}
          </button>
        ))}
      </nav>
    </div>
  )
}
