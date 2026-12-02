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
  const [icsUrl, setIcsUrl] = useState(s.calendarIcsUrl)
  const [gClientId, setGClientId] = useState(s.googleClientId)
  const [gSecret, setGSecret] = useState('')
  const [gStatus, setGStatus] = useState<string | null>(null)
  const [mailAddr, setMailAddr] = useState(s.mailAddress)
  const [mailPass, setMailPass] = useState('')
  const [imapHost, setImapHost] = useState(s.imapHost)
  const [smtpHost, setSmtpHost] = useState(s.smtpHost)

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

  const saveGoogle = async () => {
    let next = await window.assissbot.updateSettings({ googleClientId: gClientId.trim(), calendarIcsUrl: icsUrl.trim() })
    if (gSecret.trim()) next = await window.assissbot.setSecret('googleClientSecret', gSecret)
    setGSecret('')
    onChange(next)
    if (icsUrl.trim()) await window.assissbot.calendarSync().catch(() => undefined)
    setGStatus('Calendar settings saved.')
  }

  const connectGoogle = async () => {
    await saveGoogle()
    setGStatus('Waiting for browser sign-in…')
    const r = await window.assissbot.googleConnect()
    setGStatus(r.ok ? `Connected ${r.email ?? 'Google account'}` : (r.error ?? 'Connection failed'))
    onChange(await window.assissbot.getSettings())
  }

  const saveMail = async () => {
    let next = await window.assissbot.updateSettings({
      mailAddress: mailAddr.trim(),
      imapHost: imapHost.trim() || 'imap.gmail.com',
      smtpHost: smtpHost.trim() || 'smtp.gmail.com'
    })
    if (mailPass.trim()) next = await window.assissbot.setSecret('mailPassword', mailPass)
    setMailPass('')
    onChange(next)
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-4">
      <h1 className="mb-5 text-[20px] font-semibold tracking-[-0.03em]">Settings</h1>

      <section className="mb-5">
        <SectionLabel>Experience & Right Dock</SectionLabel>
        <Card className="divide-y divide-border p-0">
          <div className="p-4">
            <div className="text-[13.5px] font-medium">Mode</div>
            <p className="mb-2.5 text-[12px] text-faint">
              {s.mode === 'accessibility'
                ? 'For using the computer without sight: Assissbot announces screen changes, reminders, and meetings aloud.'
                : 'Voice and typing, with full Planner, Mail, Calendar, Vault, and live execution logs.'}
            </p>
            <Segmented value={s.mode} onChange={(v) => update({ mode: v })} options={[['normal', 'Normal'], ['accessibility', 'Accessibility']]} />
          </div>
          <div className="p-4">
            <div className="mb-2.5 text-[13.5px] font-medium">Appearance</div>
            <Segmented value={s.theme} onChange={(v) => update({ theme: v })} options={[['dark', 'Dark'], ['light', 'Light'], ['contrast', 'High contrast']]} />
          </div>
          <div className="space-y-3 p-4">
            <Toggle title="Float always on top" sub="Keep the right-side Assissbot panel pinned above other windows." checked={s.dockPinned} onChange={(v) => update({ dockPinned: v })} />
            <Toggle title="Compact right panel" sub="Use a narrower 460 px sidebar instead of the full 820 px workspace." checked={s.dockCompact} onChange={(v) => update({ dockCompact: v })} />
            <div>
              <div className="mb-1 text-[13.5px] font-medium">Meeting reminder lead time · {s.reminderLeadMinutes} min</div>
              <Slider value={[s.reminderLeadMinutes]} min={0} max={60} step={5} onValueChange={([v]) => update({ reminderLeadMinutes: v })} />
            </div>
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Google Calendar & Mail Integrations</SectionLabel>
        <Card className="divide-y divide-border p-0">
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] font-semibold">Google Calendar & Gmail (OAuth)</div>
                <div className="text-[12px] text-faint">
                  {s.googleConnected ? `Connected: ${s.googleEmail || 'Google account'}` : 'Connect via Google OAuth Desktop Client ID, or use the iCal (.ics) feed below.'}
                </div>
              </div>
              {s.googleConnected && (
                <Button variant="secondary" size="sm" onClick={() => void window.assissbot.googleDisconnect().then(onChange)}>Disconnect</Button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Field label="Google OAuth Client ID"><Input value={gClientId} onChange={(e) => setGClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" /></Field>
              <Field label="Client Secret (if required)"><Input type="password" value={gSecret} onChange={(e) => setGSecret(e.target.value)} placeholder={s.googleClientSecretMasked || 'Optional for PKCE'} /></Field>
            </div>
            <Field label="Google Calendar Private iCal (.ics) URL" hint="Zero-OAuth option: paste your Google Calendar 'Secret address in iCal format' URL.">
              <Input value={icsUrl} onChange={(e) => setIcsUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/.../basic.ics" />
            </Field>
            {gStatus && <p className="text-[12px] text-muted">{gStatus}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={saveGoogle}>Save Calendar settings</Button>
              <Button onClick={connectGoogle} className="bg-accent text-accent-foreground hover:opacity-90">Connect Google</Button>
            </div>
          </div>

          <div className="space-y-3 p-4">
            <div className="text-[14px] font-semibold">Direct Mail (IMAP / SMTP App Password)</div>
            <p className="text-[12px] text-faint">Alternative to Gmail OAuth — works with Gmail App Passwords, Outlook, or any TLS IMAP/SMTP provider.</p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Field label="Email address"><Input type="email" value={mailAddr} onChange={(e) => setMailAddr(e.target.value)} placeholder="you@gmail.com" /></Field>
              <Field label="App password"><Input type="password" value={mailPass} onChange={(e) => setMailPass(e.target.value)} placeholder={s.mailPasswordMasked || 'App password'} /></Field>
              <Field label="IMAP host"><Input value={imapHost} onChange={(e) => setImapHost(e.target.value)} placeholder="imap.gmail.com" /></Field>
              <Field label="SMTP host"><Input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.gmail.com" /></Field>
            </div>
            <Button variant="secondary" onClick={saveMail}>Save Mail credentials</Button>
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Provider Studio</SectionLabel>
        <Card className="divide-y divide-border p-0">
          <div className="p-4">
            <div className="text-[13.5px] font-medium">Reasoning provider</div>
            <p className="mb-2.5 text-[12px] text-faint">Switching never changes what Assissbot is allowed to do — the safety rules run on this device.</p>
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
            <p className="text-[11.5px] text-faint">Keys are encrypted with OS secure storage (DPAPI / Keychain) and never sent to the AI as text.</p>
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Voice</SectionLabel>
        <Card className="space-y-4">
          <div>
            <div className="text-[13.5px] font-medium">Speech engine</div>
            <p className="mb-2.5 text-[12px] text-faint">Auto uses Sarvam when a key is set and online; otherwise local system speech.</p>
            <Segmented value={s.voiceEngine} onChange={(v) => update({ voiceEngine: v })} options={[['auto', 'Auto'], ['sarvam', 'Sarvam'], ['system', 'Offline']]} />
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
            <Toggle title="Hands-free" sub={'Say “Hey Assissbot” any time, or “stop”. Detected locally.'} checked={s.handsFree} onChange={(v) => update({ handsFree: v })} />
            <Toggle title="Speak replies" sub="Read answers aloud" checked={s.speakReplies} onChange={(v) => update({ speakReplies: v })} />
            <Toggle title="Start at sign-in" sub="Opens hidden in the tray at login, already listening." checked={s.startAtLogin} onChange={(v) => update({ startAtLogin: v })} />
          </div>
          <div className="border-t border-border pt-3">
            <Field label="Push-to-talk shortcut" hint="Works from any app. Pressing it while Assissbot is working stops it.">
              <Input defaultValue={s.hotkey} onBlur={(e) => update({ hotkey: e.target.value.trim() || 'Control+Shift+Space' })} />
            </Field>
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Autonomy & Narration</SectionLabel>
        <Card className="divide-y divide-border p-0">
          <div className="space-y-2.5 p-4">
            <Segmented value={s.autonomy} onChange={(v) => update({ autonomy: v })} options={[['guide', 'Guide'], ['assist', 'Assist'], ['delegate', 'Delegate']]} />
            <p className="text-[12.5px] text-muted">
              {s.autonomy === 'guide' ? 'Guide: Assissbot explains and reads the screen. Every action needs your OK.'
                : s.autonomy === 'delegate' ? 'Delegate: Assissbot carries out supported tasks end to end within its limits.'
                  : 'Assist: Assissbot handles navigation and reversible steps, and involves you in decisions.'}
            </p>
          </div>
          <div className="space-y-2.5 p-4">
            <Segmented value={s.narration} onChange={(v) => update({ narration: v })}
              options={[['essential', 'Essential'], ['balanced', 'Balanced'], ['detailed', 'Detailed'], ['complete', 'All']]} />
            <Toggle title="Read notifications aloud" sub="Banking and payment notifications are announced without their content." checked={s.readNotifications} onChange={(v) => update({ readNotifications: v })} />
          </div>
        </Card>
      </section>

      <section className="mb-5">
        <SectionLabel>Trusted person & Privacy</SectionLabel>
        <Card className="divide-y divide-border p-0">
          <div className="space-y-3 p-4">
            <p className="text-[12.5px] leading-5 text-muted">
              Say “I need help” and Assissbot prepares an email draft to this person — never passwords or banking details.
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
          </div>
          <div className="space-y-3 p-4">
            <div className="flex items-center gap-2 text-[13.5px] font-medium"><Lock className="size-4 text-muted" />Privacy & permissions</div>
            <Toggle title="Let the AI read notifications & mail" sub="Needed for summarizing notifications or inbox emails." checked={s.allowNotificationContent} onChange={(v) => update({ allowNotificationContent: v })} />
            <Toggle title="Allow screen pictures" sub="Send a picture of a non-private window to the AI when UI automation isn't enough." checked={s.allowScreenImages} onChange={(v) => update({ allowScreenImages: v })} />
            <Toggle title="Allow camera photos" sub="Allow Assissbot to read documents with your camera without asking each time." checked={s.allowCameraImages} onChange={(v) => update({ allowCameraImages: v })} />
          </div>
        </Card>
      </section>

      <p className="pb-2 text-center text-[11.5px] text-faint">
        Automation helper: {helper === null ? 'checking…' : helper ? 'running' : 'not available'} · Contains open-source software (see LICENSE).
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
