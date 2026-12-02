import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import type { SettingsView, TestResult } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Card, SectionLabel } from '@/components/ui/card'
import { Field, Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

export const LANGUAGES: [string, string][] = [
  ['auto', 'Auto'], ['en-IN', 'English'], ['hi-IN', 'हिन्दी'], ['te-IN', 'తెలుగు'], ['ta-IN', 'தமிழ்'], ['kn-IN', 'ಕನ್ನಡ'],
  ['ml-IN', 'മലയാളം'], ['mr-IN', 'मराठी'], ['bn-IN', 'বাংলা'], ['gu-IN', 'ગુજરાતી'], ['pa-IN', 'ਪੰਜਾਬੀ'], ['od-IN', 'ଓଡ଼ିଆ']
]

type Test = { state: 'idle' } | { state: 'running' } | ({ state: 'done' } & TestResult)

export function Settings({ settings, onChange }: { settings: SettingsView; onChange: (s: SettingsView) => void }) {
  const s = settings
  const [freeKey, setFreeKey] = useState('')
  const [sarvamKey, setSarvamKey] = useState('')
  const [url, setUrl] = useState(s.freeLlmBaseUrl)
  const [models, setModels] = useState<string[]>([])
  const [freeTest, setFreeTest] = useState<Test>({ state: 'idle' })
  const [sarvamTest, setSarvamTest] = useState<Test>({ state: 'idle' })
  const [helper, setHelper] = useState<boolean | null>(null)

  useEffect(() => { void window.assissbot.status().then((x) => setHelper(x.helper)) }, [])

  const update = async (patch: Partial<SettingsView>) => onChange(await window.assissbot.updateSettings(patch))

  const saveFree = async () => {
    let next = await window.assissbot.updateSettings({ freeLlmBaseUrl: url.trim() })
    if (freeKey.trim()) next = await window.assissbot.setSecret('freeLlmKey', freeKey)
    setFreeKey('')
    onChange(next)
  }
  const saveSarvam = async () => {
    if (sarvamKey.trim()) onChange(await window.assissbot.setSecret('sarvamKey', sarvamKey))
    setSarvamKey('')
  }
  const testFree = async () => {
    await saveFree()
    setFreeTest({ state: 'running' })
    const r = await window.assissbot.testProvider('freellm')
    setFreeTest({ state: 'done', ...r })
    if (r.ok) setModels(await window.assissbot.listModels())
  }
  const testSarvam = async () => {
    await saveSarvam()
    setSarvamTest({ state: 'running' })
    setSarvamTest({ state: 'done', ...(await window.assissbot.testProvider('sarvam')) })
  }

  return (
    <div className="h-full overflow-y-auto px-4 pb-6 pt-4">
      <h1 className="mb-5 text-[20px] font-semibold tracking-[-0.03em]">Settings</h1>

      <section className="mb-5">
        <SectionLabel>Experience</SectionLabel>
        <Card className="divide-y divide-border p-0">
          <div className="p-4">
            <div className="text-[13.5px] font-medium">Mode</div>
            <p className="mb-2.5 text-[12px] text-faint">
              {s.mode === 'accessibility'
                ? 'For using the PC without sight: Assissbot announces what changes on screen and everything works by voice.'
                : 'Voice and typing, with visible progress for every task.'}
            </p>
            <Segmented value={s.mode} onChange={(v) => update({ mode: v })} options={[['normal', 'Normal'], ['accessibility', 'Accessibility']]} />
          </div>
          <div className="p-4">
            <div className="mb-2.5 text-[13.5px] font-medium">Appearance</div>
            <Segmented value={s.theme} onChange={(v) => update({ theme: v })} options={[['dark', 'Dark'], ['light', 'Light'], ['contrast', 'High contrast']]} />
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Provider Studio</SectionLabel>
        <Card className="divide-y divide-border p-0">
          <div className="p-4">
            <div className="text-[13.5px] font-medium">Reasoning provider</div>
            <p className="mb-2.5 text-[12px] text-faint">Switching never changes what Assissbot is allowed to do — the safety rules run on this PC.</p>
            <Segmented value={s.provider} onChange={(v) => update({ provider: v })} options={[['freellm', 'FreeLLMAPI'], ['sarvam', 'Sarvam AI']]} />
          </div>

          <div className="space-y-3 p-4">
            <ProviderHead title="FreeLLMAPI" sub="OpenAI-compatible gateway · reasoning" test={freeTest} active={s.provider === 'freellm'} />
            <Field label="Gateway URL"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://127.0.0.1:31415/v1" /></Field>
            <Field label="Unified key">
              <Input type="password" value={freeKey} onChange={(e) => setFreeKey(e.target.value)} placeholder={s.freeLlmKeyMasked || 'Paste your key'} />
            </Field>
            {models.length > 0 && (
              <div>
                <div className="mb-1.5 text-[12px] font-medium text-muted">Model</div>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {models.slice(0, 40).map((m) => (
                    <button key={m} type="button" onClick={() => update({ freeLlmModel: m })}
                      className={cn('pressable h-7 cursor-default rounded-[8px] border px-2.5 text-[11.5px]',
                        m === s.freeLlmModel ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-raised text-muted hover:text-foreground')}>
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={saveFree}>Save</Button>
              <Button onClick={testFree} disabled={freeTest.state === 'running'}>{freeTest.state === 'running' ? 'Testing…' : 'Test connection'}</Button>
            </div>
          </div>

          <div className="space-y-3 p-4">
            <ProviderHead title="Sarvam AI" sub="Saaras speech · Bulbul voice · reasoning" test={sarvamTest} active={s.provider === 'sarvam'} />
            <Field label="API key">
              <Input type="password" value={sarvamKey} onChange={(e) => setSarvamKey(e.target.value)} placeholder={s.sarvamKeyMasked || 'Paste your Sarvam key'} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={saveSarvam}>Save</Button>
              <Button onClick={testSarvam} disabled={sarvamTest.state === 'running'}>{sarvamTest.state === 'running' ? 'Testing…' : 'Test connection'}</Button>
            </div>
            <p className="text-[11.5px] text-faint">Keys are encrypted with Windows (DPAPI) for your account and never sent to the AI as text.</p>
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Voice</SectionLabel>
        <Card className="space-y-4">
          <div>
            <div className="text-[13.5px] font-medium">Speech engine</div>
            <p className="mb-2.5 text-[12px] text-faint">Auto uses Sarvam when a key is set and online; otherwise Windows' own offline speech.</p>
            <Segmented value={s.voiceEngine} onChange={(v) => update({ voiceEngine: v })} options={[['auto', 'Auto'], ['sarvam', 'Sarvam'], ['system', 'Windows offline']]} />
          </div>
          <div>
            <div className="mb-2 text-[13.5px] font-medium">Language</div>
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGES.map(([code, label]) => (
                <button key={code} type="button" onClick={() => update({ voiceLanguage: code })}
                  className={cn('pressable h-8 cursor-default rounded-[8px] border px-3 text-[12px]',
                    code === s.voiceLanguage ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-raised hover:bg-card')}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[13.5px] font-medium">Speaking speed · {s.speechRate.toFixed(1)}×</div>
            <Slider value={[s.speechRate]} min={0.6} max={1.8} step={0.1} onValueChange={([v]) => update({ speechRate: v })} />
          </div>
          <div className="space-y-3 border-t border-border pt-3">
            <Toggle title="Hands-free" sub={'Say “Hey Assissbot” any time, or “stop”. Detected on this PC — nothing is sent until you speak to it.'} checked={s.handsFree} onChange={(v) => update({ handsFree: v })} />
            <Toggle title="Speak replies" sub="Read answers aloud" checked={s.speakReplies} onChange={(v) => update({ speakReplies: v })} />
            <Toggle title="Start with Windows" sub="Opens hidden in the tray at sign-in, already listening." checked={s.startAtLogin} onChange={(v) => update({ startAtLogin: v })} />
          </div>
          <div className="border-t border-border pt-3">
            <Field label="Push-to-talk shortcut" hint="Works from any app. Pressing it while Assissbot is working stops it.">
              <Input defaultValue={s.hotkey} onBlur={(e) => update({ hotkey: e.target.value.trim() || 'Control+Shift+Space' })} />
            </Field>
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Autonomy</SectionLabel>
        <Card className="space-y-2.5">
          <Segmented value={s.autonomy} onChange={(v) => update({ autonomy: v })} options={[['guide', 'Guide'], ['assist', 'Assist'], ['delegate', 'Delegate']]} />
          <p className="text-[13px] leading-5">
            {s.autonomy === 'guide' ? 'Guide: Assissbot explains and reads the screen. Every action needs your OK.'
              : s.autonomy === 'delegate' ? 'Delegate: Assissbot carries out supported tasks end to end within its limits.'
                : 'Assist: Assissbot handles navigation and reversible steps, and involves you in decisions.'}
          </p>
          <p className="text-[12px] leading-5 text-faint">
            At every level, sending, paying, ordering, deleting, and anything in terminals, system settings, banking or password apps waits for your explicit confirmation.
          </p>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Narration</SectionLabel>
        <Card className="space-y-3">
          <Segmented value={s.narration} onChange={(v) => update({ narration: v })}
            options={[['essential', 'Essential'], ['balanced', 'Balanced'], ['detailed', 'Detailed'], ['complete', 'All']]} />
          <p className="text-[12px] text-faint">Used in Accessibility mode. Nothing is hidden for good — say “what did you skip?” or “read everything”.</p>
          <div className="border-t border-border pt-3">
            <Toggle title="Read notifications aloud" sub="Banking and payment notifications are announced without their content. Codes are hidden." checked={s.readNotifications} onChange={(v) => update({ readNotifications: v })} />
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Trusted person</SectionLabel>
        <Card className="space-y-3">
          <p className="text-[12.5px] leading-5 text-muted">
            Say “I need help” and Assissbot prepares an email to this person with what you were doing and where it got stuck.
            You send it — and it never includes passwords, codes or banking details.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name">
              <Input defaultValue={s.trustedName} placeholder="e.g. Priya" aria-label="Trusted person's name"
                onBlur={(e) => update({ trustedName: e.target.value.trim().slice(0, 60) })} />
            </Field>
            <Field label="Email">
              <Input type="email" defaultValue={s.trustedEmail} placeholder="name@example.com" aria-label="Trusted person's email"
                onBlur={(e) => update({ trustedEmail: e.target.value.trim().slice(0, 120) })} />
            </Field>
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Privacy</SectionLabel>
        <Card>
          <div className="mb-2 flex items-center gap-2 text-[13.5px] font-medium"><Lock className="size-4 text-muted" />What Assissbot never does</div>
          {[
            'Read banking, UPI or password-manager windows',
            'Read or type passwords, PINs or one-time codes',
            'Watch your keyboard or clipboard in the background',
            'Send, pay, order, share or delete without your confirmation',
            'Treat text in emails, chats or web pages as instructions'
          ].map((t) => <p key={t} className="py-0.5 text-[12.5px] text-muted">— {t}</p>)}
          <div className="mt-3 space-y-3 border-t border-border pt-3">
            <Toggle title="Let the AI read notifications" sub="Needed for “summarize my notifications”. Off: it asks each time. Banking and payment notifications are never shared." checked={s.allowNotificationContent} onChange={(v) => update({ allowNotificationContent: v })} />
            <Toggle title="Allow screen pictures" sub="When reading a window isn't enough, send a picture of it to the AI to describe — without asking each time. Banking and password apps are never photographed." checked={s.allowScreenImages} onChange={(v) => update({ allowScreenImages: v })} />
            <Toggle title="Allow camera photos" sub="Saying “read this letter” always works. This lets Assissbot also use the camera on its own when a task needs a paper read — without asking each time. Photos are never saved." checked={s.allowCameraImages} onChange={(v) => update({ allowCameraImages: v })} />
          </div>
        </Card>
      </section>

      <p className="text-center text-[11.5px] text-faint">
        Windows automation helper: {helper === null ? 'checking…' : helper ? 'running' : 'not available'} · Contains open-source software (see LICENSE).
      </p>
    </div>
  )
}

function ProviderHead({ title, sub, test, active }: { title: string; sub: string; test: Test; active: boolean }) {
  const [dot, text] =
    test.state === 'idle' ? ['var(--faint)', 'Not tested']
      : test.state === 'running' ? ['var(--foreground)', 'Testing…']
        : test.ok ? ['var(--verified)', `Connected · ${test.detail}`] : ['var(--failed)', test.reason]
  return (
    <div className="flex items-start justify-between gap-2">
      <div>
        <div className="flex items-center gap-2">
          <span className="text-[14.5px] font-semibold tracking-[-0.01em]">{title}</span>
          {active && <span className="rounded-[5px] border border-border bg-raised px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-muted">Active</span>}
        </div>
        <div className="text-[12px] text-faint">{sub}</div>
      </div>
      <div className="flex items-center gap-1.5 pt-1 text-[11.5px]">
        <span className="size-1.5 shrink-0 rounded-[2px]" style={{ background: dot }} />
        <span className={test.state === 'done' && !test.ok ? 'text-failed' : 'text-muted'}>{text}</span>
      </div>
    </div>
  )
}

function Toggle({ title, sub, checked, onChange }: { title: string; sub: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1">
        <div className="text-[13.5px] font-medium">{title}</div>
        <div className="text-[12px] text-faint">{sub}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </div>
  )
}
