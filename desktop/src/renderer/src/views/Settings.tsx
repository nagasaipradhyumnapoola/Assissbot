import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import type { SettingsView, TestResult } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field, Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { ShortcutRecorder } from '@/components/ShortcutRecorder'
import { cn } from '@/lib/utils'

export const LANGUAGES: [string, string][] = [
  ['auto', 'Auto'], ['en-IN', 'English'], ['hi-IN', 'हिन्दी'], ['te-IN', 'తెలుగు'], ['ta-IN', 'தமிழ்'], ['kn-IN', 'ಕನ್ನಡ'],
  ['ml-IN', 'മലയാളം'], ['mr-IN', 'मराठी'], ['bn-IN', 'বাংলা'], ['gu-IN', 'ગુજરાતી'], ['pa-IN', 'ਪੰਜਾਬੀ'], ['od-IN', 'ଓଡ଼ିଆ']
]

type SettingsTab = 'general' | 'voice' | 'ai' | 'integrations' | 'privacy'
type Test = { state: 'idle' } | { state: 'running' } | ({ state: 'done' } & TestResult)

export function Settings({ settings, onChange }: { settings: SettingsView; onChange: (s: SettingsView) => void }) {
  const s = settings
  const [section, setSection] = useState<SettingsTab>('general')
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
    <div className="flex h-full flex-col overflow-y-auto px-5 py-4">
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <h1 className="font-[family-name:var(--font-editorial)] text-[24px] font-semibold tracking-[-0.02em]">Settings</h1>
        <span className="text-[11.5px] text-faint">
          Rust native engine: {helper === null ? 'checking…' : helper ? 'active' : 'unavailable'}
        </span>
      </div>

      <Segmented
        className="mb-5"
        value={section}
        onChange={setSection}
        options={[
          ['general', 'General'],
          ['voice', 'Voice & Keys'],
          ['ai', 'AI Models'],
          ['integrations', 'Calendar & Mail'],
          ['privacy', 'Privacy']
        ]}
      />

      {section === 'general' && (
        <div className="enter space-y-4">
          <Card className="space-y-4">
            <div>
              <div className="text-[13.5px] font-semibold">Operating mode</div>
              <p className="mb-2.5 text-[12px] text-faint">Accessibility activates instant native screen narration and spoken confirmations.</p>
              <Segmented value={s.mode} onChange={(v) => update({ mode: v })} options={[['normal', 'Normal'], ['accessibility', 'Accessibility']]} />
            </div>

            <div>
              <div className="mb-2 text-[13.5px] font-semibold">Appearance</div>
              <Segmented value={s.theme} onChange={(v) => update({ theme: v })} options={[['dark', 'Dark'], ['light', 'Light'], ['contrast', 'High contrast']]} />
            </div>
          </Card>

          <Card className="space-y-3.5">
            <Toggle title="Always on top" sub="Pin floating right-docked panel above other windows." checked={s.dockPinned} onChange={(v) => update({ dockPinned: v })} />
            <Toggle title="Compact dock width" sub="Use a 460 px sidebar instead of the wide 820 px layout." checked={s.dockCompact} onChange={(v) => update({ dockCompact: v })} />
            <Toggle title="Launch at login" sub="Start silently in the tray with hands-free wake active." checked={s.startAtLogin} onChange={(v) => update({ startAtLogin: v })} />
            <div className="pt-1">
              <div className="mb-1.5 text-[13px] font-medium">Meeting lead reminder · {s.reminderLeadMinutes} min</div>
              <Slider value={[s.reminderLeadMinutes]} min={0} max={60} step={5} onValueChange={([v]) => update({ reminderLeadMinutes: v })} />
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="text-[13.5px] font-semibold">Autonomy & screen detail</div>
            <Segmented value={s.autonomy} onChange={(v) => update({ autonomy: v })} options={[['guide', 'Guide'], ['assist', 'Assist'], ['delegate', 'Delegate']]} />
            <Segmented value={s.narration} onChange={(v) => update({ narration: v })} options={[['essential', 'Essential'], ['balanced', 'Balanced'], ['detailed', 'Detailed'], ['complete', 'All']]} />
            <Toggle title="Read notifications aloud" sub="Banking and OTP content stays hidden automatically." checked={s.readNotifications} onChange={(v) => update({ readNotifications: v })} />
          </Card>
        </div>
      )}

      {section === 'voice' && (
        <div className="enter space-y-4">
          <Card className="space-y-4">
            <div>
              <div className="mb-1.5 text-[13.5px] font-semibold">Custom global shortcut</div>
              <ShortcutRecorder value={s.hotkey} onSave={async (hotkey) => { await update({ hotkey }) }} />
            </div>

            <div className="space-y-3 pt-1">
              <Toggle title="Hands-free wake word" sub={'Say “Hey Bot” to listen or “Stop Bot” to interrupt immediately.'} checked={s.handsFree} onChange={(v) => update({ handsFree: v })} />
              <Toggle title="Speak replies" sub="Read Assissbot responses aloud automatically." checked={s.speakReplies} onChange={(v) => update({ speakReplies: v })} />
            </div>

            <div>
              <div className="mb-1.5 text-[13px] font-medium">Speech speed · {s.speechRate.toFixed(1)}×</div>
              <Slider value={[s.speechRate]} min={0.6} max={1.8} step={0.1} onValueChange={([v]) => update({ speechRate: v })} />
            </div>
          </Card>

          <Card className="space-y-3.5">
            <div>
              <div className="mb-2 text-[13.5px] font-semibold">Voice engine</div>
              <Segmented value={s.voiceEngine} onChange={(v) => update({ voiceEngine: v })} options={[['auto', 'Auto'], ['sarvam', 'Sarvam'], ['system', 'Offline']]} />
            </div>
            <div>
              <div className="mb-2 text-[13px] font-medium">Language</div>
              <div className="flex flex-wrap gap-1.5">
                {LANGUAGES.map(([code, label]) => (
                  <button key={code} type="button" onClick={() => update({ voiceLanguage: code })}
                    className={cn('pressable h-8 cursor-pointer rounded-[9px] px-3 text-[12px] font-medium transition-colors',
                      code === s.voiceLanguage ? 'bg-primary text-white' : 'bg-raised text-muted hover:text-foreground')}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </Card>
        </div>
      )}

      {section === 'ai' && (
        <div className="enter space-y-4">
          <Card className="space-y-3">
            <div className="text-[13.5px] font-semibold">Active reasoning provider</div>
            <Segmented value={s.provider} onChange={(v) => update({ provider: v })} options={[['freellm', 'FreeLLMAPI'], ['sarvam', 'Sarvam AI']]} />
          </Card>

          <Card className="space-y-3">
            <ProviderHead title="FreeLLMAPI" sub="OpenAI-compatible endpoint" test={freeTest} active={s.provider === 'freellm'} />
            <Field label="Gateway URL"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://127.0.0.1:31415/v1" /></Field>
            <Field label="API key">
              <Input type="password" value={freeKey} onChange={(e) => setFreeKey(e.target.value)} placeholder={s.freeLlmKeyMasked || 'Paste key'} />
            </Field>
            {models.length > 0 && (
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pt-1">
                {models.slice(0, 40).map((m) => (
                  <button key={m} type="button" onClick={() => update({ freeLlmModel: m })}
                    className={cn('pressable h-7 cursor-pointer rounded-[8px] px-2.5 text-[11.5px] font-medium',
                      m === s.freeLlmModel ? 'bg-primary text-white' : 'bg-raised text-muted hover:text-foreground')}>
                    {m}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="secondary" onClick={saveFree}>Save</Button>
              <Button onClick={testFree} disabled={freeTest.state === 'running'}>{freeTest.state === 'running' ? 'Testing…' : 'Test connection'}</Button>
            </div>
          </Card>

          <Card className="space-y-3">
            <ProviderHead title="Sarvam AI" sub="Speech + reasoning" test={sarvamTest} active={s.provider === 'sarvam'} />
            <Field label="API key">
              <Input type="password" value={sarvamKey} onChange={(e) => setSarvamKey(e.target.value)} placeholder={s.sarvamKeyMasked || 'Paste Sarvam key'} />
            </Field>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="secondary" onClick={saveSarvam}>Save</Button>
              <Button onClick={testSarvam} disabled={sarvamTest.state === 'running'}>{sarvamTest.state === 'running' ? 'Testing…' : 'Test connection'}</Button>
            </div>
          </Card>
        </div>
      )}

      {section === 'integrations' && (
        <div className="enter space-y-4">
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] font-semibold">Google Calendar & Gmail</div>
                <div className="text-[12px] text-faint">
                  {s.googleConnected ? `Connected: ${s.googleEmail || 'Google account'}` : 'Connect OAuth or paste your private iCal feed URL.'}
                </div>
              </div>
              {s.googleConnected && (
                <Button variant="secondary" size="sm" onClick={() => void window.assissbot.googleDisconnect().then(onChange)}>Disconnect</Button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Field label="OAuth Client ID"><Input value={gClientId} onChange={(e) => setGClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" /></Field>
              <Field label="Client Secret"><Input type="password" value={gSecret} onChange={(e) => setGSecret(e.target.value)} placeholder={s.googleClientSecretMasked || 'Optional for PKCE'} /></Field>
            </div>
            <Field label="Private iCal (.ics) URL">
              <Input value={icsUrl} onChange={(e) => setIcsUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/.../basic.ics" />
            </Field>
            {gStatus && <p className="text-[12px] text-primary">{gStatus}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={saveGoogle}>Save</Button>
              <Button onClick={connectGoogle}>Connect Google</Button>
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="text-[14px] font-semibold">Direct Mail (IMAP / SMTP)</div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Field label="Email"><Input type="email" value={mailAddr} onChange={(e) => setMailAddr(e.target.value)} placeholder="you@gmail.com" /></Field>
              <Field label="App password"><Input type="password" value={mailPass} onChange={(e) => setMailPass(e.target.value)} placeholder={s.mailPasswordMasked || 'App password'} /></Field>
              <Field label="IMAP host"><Input value={imapHost} onChange={(e) => setImapHost(e.target.value)} placeholder="imap.gmail.com" /></Field>
              <Field label="SMTP host"><Input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.gmail.com" /></Field>
            </div>
            <Button variant="secondary" onClick={saveMail}>Save Mail credentials</Button>
          </Card>
        </div>
      )}

      {section === 'privacy' && (
        <div className="enter space-y-4">
          <Card className="space-y-3">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Lock className="size-4 text-primary" />Local permissions
            </div>
            <Toggle title="Summarize notifications & mail" sub="Allow reading non-private alerts and inbox mail." checked={s.allowNotificationContent} onChange={(v) => update({ allowNotificationContent: v })} />
            <Toggle title="Allow screen captures" sub="Inspect non-private windows visually when UI automation isn't enough." checked={s.allowScreenImages} onChange={(v) => update({ allowScreenImages: v })} />
            <Toggle title="Allow camera document reader" sub="Read physical letters with your camera without re-asking." checked={s.allowCameraImages} onChange={(v) => update({ allowCameraImages: v })} />
          </Card>

          <Card className="space-y-3">
            <div className="text-[14px] font-semibold">Trusted contact</div>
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
            <p className="text-[11.5px] text-faint">All secrets stay encrypted in OS storage (DPAPI / Keychain).</p>
          </Card>
        </div>
      )}
    </div>
  )
}

function ProviderHead({ title, sub, test, active }: { title: string; sub: string; test: Test; active: boolean }) {
  const [dot, text] =
    test.state === 'idle' ? ['var(--faint)', 'Not tested']
      : test.state === 'running' ? ['var(--primary)', 'Testing…']
        : test.ok ? ['var(--verified)', `Connected · ${test.detail}`] : ['var(--failed)', test.reason]
  return (
    <div className="flex items-start justify-between gap-2">
      <div>
        <div className="flex items-center gap-2">
          <span className="text-[14.5px] font-semibold tracking-[-0.01em]">{title}</span>
          {active && <span className="rounded-[6px] bg-primary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-white">Active</span>}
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
        <div className="text-[13px] font-medium">{title}</div>
        <div className="text-[11.5px] text-faint">{sub}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </div>
  )
}
