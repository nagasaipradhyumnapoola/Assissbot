import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BellRing, Bot, CalendarDays, FolderOpen, Kanban, Mail, PanelRightClose, PanelRightOpen,
  Pin, PinOff, Plus, Settings as SettingsIcon, Terminal, X
} from 'lucide-react'
import type { LiveLogEntry, SettingsView } from '@shared/types'
import { Home } from '@/views/Home'
import { Planner } from '@/views/Planner'
import { MailView } from '@/views/MailView'
import { CalendarView } from '@/views/CalendarView'
import { VaultView } from '@/views/VaultView'
import { Activity } from '@/views/Activity'
import { Settings } from '@/views/Settings'
import { Onboarding } from '@/views/Onboarding'
import { Mark } from '@/components/Mark'
import { useAgent } from '@/hooks/useAgent'
import { useVoice } from '@/hooks/useVoice'
import { applyTheme, cn } from '@/lib/utils'
import { earcon } from '@/lib/earcon'
import { serveCameraRequests } from '@/lib/camera'

type Tab = 'assistant' | 'planner' | 'mail' | 'calendar' | 'vault' | 'logs' | 'settings'

const NAV_ITEMS: { id: Tab; icon: typeof Bot; label: string }[] = [
  { id: 'assistant', icon: Bot, label: 'Assistant' },
  { id: 'planner', icon: Kanban, label: 'Planner' },
  { id: 'mail', icon: Mail, label: 'Mail' },
  { id: 'calendar', icon: CalendarDays, label: 'Calendar' },
  { id: 'vault', icon: FolderOpen, label: 'Personal Vault' },
  { id: 'logs', icon: Terminal, label: 'Logs & Activity' }
]

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

export default function App() {
  const [settings, setSettings] = useState<SettingsView | null>(null)
  const [tab, setTab] = useState<Tab>('assistant')
  const [showLogStrip, setShowLogStrip] = useState(false)
  const [liveLogs, setLiveLogs] = useState<LiveLogEntry[]>([])
  const [alertBanner, setAlertBanner] = useState<{ title: string; body: string; link?: string } | null>(null)
  const settingsRef = useRef<SettingsView | null>(null)
  settingsRef.current = settings

  useEffect(() => {
    void window.assissbot.getSettings().then((s) => { setSettings(s); applyTheme(s.theme) })
    void window.assissbot.logs().then(setLiveLogs)
    const offLog = window.assissbot.onLog((entry) => setLiveLogs((prev) => [...prev.slice(-49), entry]))
    const offSettings = window.assissbot.onSettingsChanged((s) => { setSettings(s); applyTheme(s.theme) })
    const offRem = window.assissbot.onReminderFired((r) => setAlertBanner({ title: 'Reminder due', body: r.text }))
    const offCal = window.assissbot.onCalendarAlert(({ event, kind }) =>
      setAlertBanner({ title: kind === 'start' ? 'Meeting starting now' : 'Upcoming meeting', body: event.title, link: event.meetingLink })
    )
    return () => { offLog(); offSettings(); offRem(); offCal() }
  }, [])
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
    const p = pendingRef.current
    void voice.speak(p ? `${reply} To confirm: ${p.headline}. Say: confirm ${p.code.split('').join(' ')}. Or say no.` : reply)
  })
  pendingRef.current = agent.pending

  const startListening = useCallback(() => { earcon.listening(); void voice.start() }, [voice.start])

  useEffect(() => window.assissbot.onVoiceTrigger((p) => { if (p?.source !== 'wake') setTab('assistant'); startListening() }), [startListening])
  useEffect(() => window.assissbot.onVoiceStop(() => { voice.stopSpeaking(); voice.stopListening(); earcon.stopped() }), [voice])
  useEffect(() => { void window.assissbot.reportVoiceState(voice.state) }, [voice.state])

  const prevVoice = useRef(voice.state)
  useEffect(() => {
    const was = prevVoice.current
    prevVoice.current = voice.state
    const s = settingsRef.current
    if (!s?.handsFree || was !== 'speaking' || voice.state !== 'idle') return
    if (agent.pending || lastReplyRef.current.trim().endsWith('?')) startListening()
  }, [voice.state, agent.pending, startListening])

  useEffect(() => {
    const s = settingsRef.current
    if (agent.error && (s?.handsFree || s?.mode === 'accessibility')) void voice.speak(agent.error)
  }, [agent.error, voice.speak])

  const announced = useRef(false)
  useEffect(() => {
    if (!settings || announced.current || !settings.onboarded) return
    announced.current = true
    if (settings.mode === 'accessibility' || settings.handsFree) {
      void voice.speak(settings.handsFree ? 'Assissbot is ready. Say "Hey Assissbot" any time.' : 'Assissbot is ready.')
    }
  }, [settings, voice.speak])

  useEffect(() => serveCameraRequests(() => earcon.heard()), [])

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

  const stopAll = useCallback(() => { agent.stop(); voice.stopSpeaking(); voice.stopListening() }, [agent, voice])

  // Keyboard shortcuts: Esc = stop, Ctrl/Cmd+1..7 = switch workspace section
  useEffect(() => {
    const order: Tab[] = ['assistant', 'planner', 'mail', 'calendar', 'vault', 'logs', 'settings']
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { stopAll(); return }
      if ((e.ctrlKey || e.metaKey) && e.key >= '1' && e.key <= '7') {
        e.preventDefault()
        setTab(order[Number(e.key) - 1])
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [stopAll])

  if (!settings) return <div className="app-backdrop grid h-full place-items-center"><Mark size={36} /></div>
  if (!settings.onboarded) return <Onboarding settings={settings} onDone={setSettings} speak={(t) => void voice.speak(t)} />

  const currentLabel = [...NAV_ITEMS, { id: 'settings' as const, label: 'Settings' }].find((x) => x.id === tab)?.label ?? 'Assissbot'

  return (
    <div className="app-backdrop flex h-full overflow-hidden">
      {/* Left Vertical Icon Rail (Screenshots #1 & #2 inspo) */}
      <aside className="flex w-[54px] shrink-0 flex-col items-center border-r border-border bg-card py-2.5" aria-label="Primary rail">
        <div className="drag mb-3 grid size-9 place-items-center rounded-[10px] border border-border bg-raised">
          <Mark size={16} />
        </div>

        <nav className="flex flex-1 flex-col items-center gap-1.5" role="tablist" aria-label="Workspace sections">
          {NAV_ITEMS.map(({ id, icon: Icon, label }, idx) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-current={tab === id ? 'page' : undefined}
              aria-label={`${label} (${isMac ? 'Cmd' : 'Ctrl'}+${idx + 1})`}
              title={`${label} (${isMac ? '⌘' : 'Ctrl+'}${idx + 1})`}
              onClick={() => setTab(id)}
              className={cn(
                'pressable relative grid size-9 cursor-default place-items-center rounded-[10px] border transition-colors',
                tab === id
                  ? 'border-accent/40 bg-accent/15 text-foreground'
                  : 'border-transparent text-faint hover:bg-raised hover:text-foreground'
              )}
            >
              {tab === id && <span className="absolute -left-[9px] h-5 w-[3px] rounded-r-[2px] bg-accent" aria-hidden />}
              <Icon className="size-[18px]" />
            </button>
          ))}
        </nav>

        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            aria-label={showLogStrip ? 'Hide live log drawer' : 'Show live log drawer'}
            title="Toggle Live Log Strip"
            onClick={() => setShowLogStrip((v) => !v)}
            className={cn(
              'pressable grid size-9 cursor-default place-items-center rounded-[10px] border transition-colors',
              showLogStrip ? 'border-border bg-raised text-foreground' : 'border-transparent text-faint hover:bg-raised hover:text-foreground'
            )}
          >
            <Terminal className="size-4" />
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'settings'}
            aria-label="Settings"
            title="Settings"
            onClick={() => setTab('settings')}
            className={cn(
              'pressable relative grid size-9 cursor-default place-items-center rounded-[10px] border transition-colors',
              tab === 'settings'
                ? 'border-accent/40 bg-accent/15 text-foreground'
                : 'border-transparent text-faint hover:bg-raised hover:text-foreground'
            )}
          >
            {tab === 'settings' && <span className="absolute -left-[9px] h-5 w-[3px] rounded-r-[2px] bg-accent" aria-hidden />}
            <SettingsIcon className="size-[18px]" />
          </button>
        </div>
      </aside>

      {/* Main Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Drag Titlebar + Dock Controls */}
        <header className={cn(
          'drag flex h-10 shrink-0 items-center gap-2 border-b border-border bg-card/60',
          isMac ? 'pl-4 pr-3' : 'pl-4 pr-[144px]'
        )}>
          <span className="text-[13px] font-semibold tracking-[-0.01em]">{currentLabel}</span>
          <span className="text-border">·</span>
          <span className="flex items-center gap-1.5 truncate text-[11.5px] font-medium text-muted">
            {settings.mode === 'accessibility' && <span className="size-1.5 rounded-[2px] bg-verified" aria-hidden />}
            {settings.provider === 'sarvam' ? 'Sarvam' : 'FreeLLMAPI'}
            {settings.mode === 'accessibility' ? ' · Accessibility' : ''}
          </span>

          <div className="no-drag ml-auto flex items-center gap-1">
            {tab === 'assistant' && agent.messages.length > 0 && (
              <button type="button" onClick={agent.reset} aria-label="New conversation"
                className="pressable flex h-6 cursor-default items-center gap-1 rounded-[6px] border border-border bg-raised/80 px-2 text-[11px] font-medium text-muted hover:text-foreground">
                <Plus className="size-3" />New
              </button>
            )}
            <button
              type="button"
              aria-label={settings.dockPinned ? 'Unpin floating panel' : 'Pin floating panel on top'}
              title={settings.dockPinned ? 'Unpin from top' : 'Pin always on top'}
              onClick={() => void window.assissbot.setPinned(!settings.dockPinned).then(setSettings)}
              className={cn(
                'pressable grid size-6 cursor-default place-items-center rounded-[6px] border',
                settings.dockPinned ? 'border-accent/50 bg-accent/15 text-foreground' : 'border-transparent text-faint hover:bg-raised hover:text-foreground'
              )}
            >
              {settings.dockPinned ? <Pin className="size-3.5" /> : <PinOff className="size-3.5" />}
            </button>
            <button
              type="button"
              aria-label={settings.dockCompact ? 'Expand right panel' : 'Compact right panel'}
              title={settings.dockCompact ? 'Expand workspace' : 'Compact panel'}
              onClick={() => void window.assissbot.setCompact(!settings.dockCompact).then(setSettings)}
              className="pressable grid size-6 cursor-default place-items-center rounded-[6px] text-faint hover:bg-raised hover:text-foreground"
            >
              {settings.dockCompact ? <PanelRightOpen className="size-3.5" /> : <PanelRightClose className="size-3.5" />}
            </button>
          </div>
        </header>

        {/* On-time Reminder / Calendar Meeting Notification Banner */}
        {alertBanner && (
          <div role="alert" aria-live="assertive" className="enter flex items-center gap-2.5 border-b border-awaiting/40 bg-awaiting/10 px-4 py-2 text-[12.5px]">
            <BellRing className="size-4 shrink-0 text-awaiting" />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-awaiting">{alertBanner.title}: </span>
              <span className="truncate">{alertBanner.body}</span>
            </div>
            {alertBanner.link && (
              <button type="button" onClick={() => window.open(alertBanner.link, '_blank')}
                className="rounded-[6px] border border-awaiting/40 bg-card px-2 py-0.5 text-[11px] font-medium hover:bg-raised">
                Join
              </button>
            )}
            <button type="button" aria-label="Dismiss alert" onClick={() => setAlertBanner(null)} className="text-muted hover:text-foreground">
              <X className="size-3.5" />
            </button>
          </div>
        )}

        <main className="min-h-0 flex-1">
          {tab === 'assistant' && (
            <Home
              userName={settings.userName} handsFree={settings.handsFree} hotkey={settings.hotkey}
              messages={agent.messages} phase={agent.phase} step={agent.step}
              pending={agent.pending} error={agent.error} voiceState={voice.state} voiceError={voice.error}
              amplitude={voice.amplitude} onSend={agent.send} onOrb={onOrb} onStop={stopAll}
              onApprove={agent.approve} onDeny={agent.deny}
              onDismissError={() => { agent.setError(null); voice.setError(null) }}
              onJump={(t) => setTab(t)}
            />
          )}
          {tab === 'planner' && <Planner />}
          {tab === 'mail' && <MailView />}
          {tab === 'calendar' && <CalendarView />}
          {tab === 'vault' && <VaultView />}
          {tab === 'logs' && <Activity initialTab="logs" />}
          {tab === 'settings' && <Settings settings={settings} onChange={setSettings} />}
        </main>

        {/* Live Multi-Process Log Drawer */}
        {showLogStrip && (
          <section aria-label="Live runtime log drawer" className="h-[150px] shrink-0 overflow-y-auto border-t border-border bg-card px-4 py-2 font-mono text-[11px]">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-sans font-medium uppercase tracking-[0.08em] text-faint">
              <span>Live Multi-Process Stream</span>
              <button type="button" onClick={() => setTab('logs')} className="hover:text-foreground">Full Logs →</button>
            </div>
            {liveLogs.length === 0 ? (
              <div className="text-faint">Waiting for events…</div>
            ) : (
              <div className="space-y-1">
                {[...liveLogs].reverse().slice(0, 20).map((l) => (
                  <div key={l.id} className="flex gap-2 truncate">
                    <span className="shrink-0 text-faint">{new Date(l.at).toLocaleTimeString()}</span>
                    <span className="shrink-0 uppercase text-muted">[{l.source}]</span>
                    <span className={cn('truncate', l.level === 'error' ? 'text-failed' : l.level === 'warn' ? 'text-awaiting' : l.level === 'ok' ? 'text-verified' : 'text-foreground')}>
                      {l.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
