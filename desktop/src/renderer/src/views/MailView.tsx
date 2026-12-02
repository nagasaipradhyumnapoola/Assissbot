import { useEffect, useState } from 'react'
import { CalendarPlus, ListPlus, Mail as MailIcon, RefreshCw, Send } from 'lucide-react'
import type { MailMessage } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export function MailView() {
  const [items, setItems] = useState<MailMessage[]>([])
  const [syncing, setSyncing] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')

  useEffect(() => { void window.assissbot.mailList().then(setItems) }, [])

  const sync = async () => {
    setSyncing(true); setErr(null)
    try {
      setItems(await window.assissbot.mailSync())
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setSyncing(false)
    }
  }

  const addTask = async (title: string, at?: number) => {
    await window.assissbot.mailAddExtracted('task', { title, at })
    setNotice(`Added "${title}" to Planner.`)
  }

  const addMeeting = async (title: string, at: number, meetingLink?: string) => {
    await window.assissbot.mailAddExtracted('meeting', { title, at, meetingLink })
    setNotice(`Added "${title}" to Calendar.`)
  }

  const send = async () => {
    if (!to.trim() || !subject.trim()) return
    setErr(null)
    try {
      await window.assissbot.mailSend(to.trim(), subject.trim(), body)
      setNotice(`Sent email to ${to.trim()}.`)
      setTo(''); setSubject(''); setBody(''); setComposing(false)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto px-5 py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.03em]">Mail & Extracted Tasks</h1>
          <p className="text-[12px] text-faint">Reads Gmail or IMAP inbox, detects upcoming meetings and deadlines, and syncs to Planner & Calendar.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setComposing((v) => !v)}><Send className="size-3.5" />Compose</Button>
          <Button onClick={sync} disabled={syncing} className="bg-accent text-accent-foreground hover:opacity-90">
            <RefreshCw className={cn('size-3.5', syncing && 'animate-spin')} />{syncing ? 'Syncing…' : 'Sync Mail'}
          </Button>
        </div>
      </div>

      {err && <div className="mb-3 rounded-[10px] border border-failed/40 bg-failed/10 px-3 py-2 text-[12.5px] text-failed">{err}</div>}
      {notice && <div className="mb-3 rounded-[10px] border border-verified/40 bg-verified/10 px-3 py-2 text-[12.5px] text-verified">{notice}</div>}

      {composing && (
        <div className="enter surface-highlight mb-4 space-y-2.5 rounded-[12px] border border-border bg-card p-3.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="To (email address)" aria-label="Recipient email" />
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Email subject" />
          </div>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            placeholder="Write your message…"
            aria-label="Email message body"
            className="w-full rounded-[10px] border border-border bg-background p-3 text-[13px] text-foreground outline-none focus:border-foreground/70"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setComposing(false)}>Cancel</Button>
            <Button onClick={send}>Send email</Button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="surface-highlight flex flex-1 flex-col items-center justify-center rounded-[12px] border border-border bg-card p-8 text-center">
          <MailIcon className="mb-2.5 size-6 text-faint" />
          <div className="text-[14px] font-medium">No synced emails yet</div>
          <p className="mt-1 max-w-[360px] text-[12.5px] text-faint">
            Connect Google (OAuth) or enter IMAP/SMTP details in Settings → Integrations, then click Sync Mail.
          </p>
        </div>
      ) : (
        <div className="surface-highlight divide-y divide-border overflow-hidden rounded-[12px] border border-border bg-card">
          {items.map((m) => (
            <div key={m.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium">{m.subject}</div>
                  <div className="truncate text-[12px] text-faint">{m.from}</div>
                </div>
                <span className="shrink-0 text-[11px] tabular-nums text-faint">{new Date(m.date).toLocaleString()}</span>
              </div>
              {m.snippet && <p className="mt-1.5 text-[12.5px] leading-5 text-muted">{m.snippet}</p>}
              {(m.extractedMeetings.length > 0 || m.extractedTasks.length > 0) && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {m.extractedMeetings.map((mt, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => void addMeeting(mt.title, mt.startAt, mt.meetingLink)}
                      className="flex cursor-default items-center gap-1.5 rounded-[7px] border border-violet-500/30 bg-violet-500/15 px-2.5 py-1 text-[11.5px] font-medium text-violet-300 hover:opacity-90"
                    >
                      <CalendarPlus className="size-3.5" />Add meeting ({new Date(mt.startAt).toLocaleDateString()})
                    </button>
                  ))}
                  {m.extractedTasks.map((t, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => void addTask(t.title, t.dueAt)}
                      className="flex cursor-default items-center gap-1.5 rounded-[7px] border border-sky-500/30 bg-sky-500/15 px-2.5 py-1 text-[11.5px] font-medium text-sky-300 hover:opacity-90"
                    >
                      <ListPlus className="size-3.5" />Add task: {t.title.slice(0, 40)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
