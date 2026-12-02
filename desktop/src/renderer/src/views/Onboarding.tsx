import { useState } from 'react'
import { Check } from 'lucide-react'
import type { SettingsView } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { Mark } from '@/components/Mark'
import { ShortcutRecorder } from '@/components/ShortcutRecorder'
import { BackgroundFX } from '@/components/BackgroundFX'
import { LANGUAGES } from './Settings'
import { cn } from '@/lib/utils'

type Step = 'welcome' | 'mode' | 'language' | 'name' | 'provider'
const ORDER: Step[] = ['welcome', 'mode', 'language', 'name', 'provider']

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

export function Onboarding({ settings, onDone, speak }: { settings: SettingsView; onDone: (s: SettingsView) => void; speak: (t: string) => void }) {
  const [step, setStep] = useState<Step>('welcome')
  const [mode, setMode] = useState(settings.mode)
  const [lang, setLang] = useState(settings.voiceLanguage)
  const [name, setName] = useState(settings.userName)
  const [hotkey, setHotkey] = useState(settings.hotkey)
  const [freeKey, setFreeKey] = useState('')
  const [sarvamKey, setSarvamKey] = useState('')
  const idx = ORDER.indexOf(step)

  const go = (to: Step) => {
    setStep(to)
    if (mode === 'accessibility') {
      speak({
        welcome: 'Welcome to Assissbot.',
        mode: 'Choose how you will use Assissbot. Accessibility mode is selected. Press Tab to reach Continue.',
        language: 'Choose your language. Auto detects what you speak.',
        name: 'What should I call you, and what keyboard shortcut would you like? Press Tab to navigate.',
        provider: 'Last step. Add your AI keys, or continue if they are already set.'
      }[to])
    }
  }

  const finish = async () => {
    if (freeKey.trim()) await window.assissbot.setSecret('freeLlmKey', freeKey)
    if (sarvamKey.trim()) await window.assissbot.setSecret('sarvamKey', sarvamKey)
    const s = await window.assissbot.updateSettings({ mode, voiceLanguage: lang, userName: name.trim(), hotkey, onboarded: true, speakReplies: true })
    if (mode === 'accessibility') speak(`You are all set. Say Hey Bot${hotkey ? ` or press ${hotkey}` : ''} from any app.`)
    onDone(s)
  }

  return (
    <div className="relative flex h-full flex-col bg-background">
      <BackgroundFX />
      <header className={cn('drag relative z-10 flex h-11 shrink-0 items-center gap-2', isMac ? 'pl-20 pr-4' : 'pl-5 pr-[144px]')}>
        <Mark size={16} />
        <span className="text-[13px] font-semibold tracking-[-0.01em]">Assissbot</span>
        <span className="text-[11.5px] font-medium text-faint">· Setup</span>
      </header>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col px-6 pb-6 pt-5">
        {step !== 'welcome' && (
          <div className="mb-6 flex gap-2" aria-hidden>
            {ORDER.slice(1).map((s, i) => (
              <span key={s} className={cn('h-[3px] flex-1 rounded-[2px] transition-colors', i < idx ? 'bg-primary' : 'bg-card')} />
            ))}
          </div>
        )}

        <div key={step} className="enter min-h-0 flex-1 overflow-y-auto">
          {step === 'welcome' && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="grid size-16 place-items-center rounded-[18px] bg-primary shadow-[0_14px_40px_-8px_rgba(37,99,235,0.75)]">
                <Mark size={34} onPrimary />
              </div>
              <div className="mt-5 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Assissbot</div>
              <h1 className="mt-2 font-[family-name:var(--font-editorial)] text-[44px] font-semibold leading-[1.03] tracking-[-0.02em]">
                Say it.<br />It's done.
              </h1>
              <p className="mt-4 max-w-[310px] text-[13.5px] leading-6 text-muted">
                Operate apps, manage mail & calendar, and verify every step — hands-free or by keyboard.
              </p>
              <div className="mt-auto w-full space-y-2.5 pt-8">
                <Button size="lg" className="w-full" onClick={() => go('mode')}>Get started</Button>
                <Button size="lg" variant="secondary" className="w-full" onClick={() => { setMode('accessibility'); setStep('mode'); speak('Accessibility mode selected. I will read every step aloud.') }}>
                  I use a screen reader
                </Button>
              </div>
            </div>
          )}

          {step === 'mode' && (
            <>
              <Title t="How will you use it?" s="You can switch any time in Settings." />
              <Choice title="Normal" body="Talk or type. See each step as Assissbot works, with visual confirmations." on={mode === 'normal'} pick={() => setMode('normal')} />
              <Choice title="Accessibility" body="For blind and low-vision use. Assissbot announces what changes on screen, and every step works by voice." on={mode === 'accessibility'} pick={() => setMode('accessibility')} />
            </>
          )}

          {step === 'language' && (
            <>
              <Title t="Your language" s="Speak naturally — mixing languages like Hinglish is fine." />
              <div className="flex flex-wrap gap-2" role="radiogroup">
                {LANGUAGES.map(([code, label]) => (
                  <button key={code} type="button" role="radio" aria-checked={lang === code} onClick={() => setLang(code)}
                    className={cn('pressable h-10 cursor-pointer rounded-[11px] px-4 text-[13.5px] font-medium transition-colors',
                      lang === code ? 'bg-primary text-white shadow-[0_6px_18px_-4px_rgba(37,99,235,0.55)]' : 'bg-card text-muted hover:bg-raised hover:text-foreground')}>
                    {code === 'auto' ? 'Auto-detect' : label}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'name' && (
            <div className="space-y-5">
              <Title t="Personalize & set your shortcut" s="Optional name, plus choose your own keyboard shortcut to wake Assissbot." />
              <Field label="Your name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <div>
                <div className="mb-1.5 text-[12px] font-medium text-muted">Activation shortcut</div>
                <ShortcutRecorder value={hotkey} onSave={async (next) => { setHotkey(next); await window.assissbot.updateSettings({ hotkey: next }) }} />
              </div>
            </div>
          )}

          {step === 'provider' && (
            <>
              <Title t="Connect the AI" s="Assissbot's safety rules run on your PC, whichever service you use." />
              <div className="space-y-3">
                <Field label="FreeLLMAPI unified key" hint={settings.freeLlmKeyMasked ? `Already set (${settings.freeLlmKeyMasked}). Leave empty to keep it.` : `Gateway: ${settings.freeLlmBaseUrl}`}>
                  <Input type="password" value={freeKey} onChange={(e) => setFreeKey(e.target.value)} placeholder={settings.freeLlmKeyMasked || 'Paste key'} />
                </Field>
                <Field label="Sarvam key (voice in Indian languages)" hint={settings.sarvamKeyMasked ? `Already set (${settings.sarvamKeyMasked}).` : 'Optional. Without it, Windows offline speech is used.'}>
                  <Input type="password" value={sarvamKey} onChange={(e) => setSarvamKey(e.target.value)} placeholder={settings.sarvamKeyMasked || 'Paste key'} />
                </Field>
                <p className="text-[12px] text-faint">Test connections and pick models later in Settings → Provider Studio.</p>
              </div>
            </>
          )}
        </div>

        {step !== 'welcome' && (
          <div className="grid grid-cols-3 gap-2 pt-4">
            <Button variant="ghost" onClick={() => go(ORDER[idx - 1])}>Back</Button>
            {step === 'provider'
              ? <Button className="col-span-2" onClick={finish}>Start using Assissbot</Button>
              : <Button className="col-span-2" onClick={() => go(ORDER[idx + 1])}>Continue</Button>}
          </div>
        )}
      </div>
    </div>
  )
}

function Title({ t, s }: { t: string; s: string }) {
  return (
    <div className="mb-5">
      <h2 className="font-[family-name:var(--font-editorial)] text-[26px] font-semibold leading-tight tracking-[-0.02em]">{t}</h2>
      <p className="mt-1.5 text-[13.5px] text-muted">{s}</p>
    </div>
  )
}

function Choice({ title, body, on, pick }: { title: string; body: string; on: boolean; pick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={pick}
      className={cn('surface-highlight pressable mb-3 block w-full cursor-pointer rounded-[16px] p-4 text-left transition-all',
        on ? 'bg-raised ring-2 ring-primary' : 'bg-card hover:bg-raised')}>
      <div className="flex items-center justify-between">
        <span className="text-[16px] font-semibold tracking-[-0.02em]">{title}</span>
        <span className={cn('grid size-5 place-items-center rounded-[7px] transition-colors',
          on ? 'bg-primary text-white' : 'bg-background text-transparent')}>
          {on && <Check className="size-3.5" />}
        </span>
      </div>
      <p className="mt-1.5 text-[13px] leading-5 text-muted">{body}</p>
    </button>
  )
}
