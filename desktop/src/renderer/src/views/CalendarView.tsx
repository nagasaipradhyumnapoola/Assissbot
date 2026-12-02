import { useEffect, useState } from 'react'
import { Calendar as CalIcon, ExternalLink, MapPin, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { CalendarEvent } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export function CalendarView() {
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [syncing, setSyncing] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [startInput, setStartInput] = useState('')
  const [location, setLocation] = useState('')
  const [link, setLink] = useState('')

  const load = () => void window.assissbot.calendarList().then(setEvents)

  useEffect(() => {
    load()
    return window.assissbot.onCalendarAlert(() => load())
  }, [])

  const sync = async () => {
    setSyncing(true); setErr(null)
    try {
      setEvents(await window.assissbot.calendarSync())
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setSyncing(false)
    }
  }

  const create = async () => {
    const startAt = Date.parse(startInput)
    if (!title.trim()) { setErr('Enter a meeting title.'); return }
    if (!Number.isFinite(startAt)) { setErr('Choose a valid meeting date and time.'); return }
    setErr(null)
    await window.assissbot.calendarAdd({
      title: title.trim(),
      startAt,
      location: location.trim() || undefined,
      meetingLink: link.trim() || undefined
    })
    setTitle(''); setStartInput(''); setLocation(''); setLink(''); setAdding(false)
    load()
  }

  const upcoming = events.filter((e) => e.startAt >= Date.now() - 3600_000)

  return (
    <div className="flex h-full flex-col overflow-y-auto px-5 py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.03em]">Calendar & Meetings</h1>
          <p className="text-[12px] text-faint">Synced with Google Calendar & iCal feeds. Fires on-time notifications and Accessibility speech.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={sync} disabled={syncing}>
            <RefreshCw className={cn('size-3.5', syncing && 'animate-spin')} />{syncing ? 'Syncing…' : 'Sync'}
          </Button>
          <Button onClick={() => setAdding((v) => !v)} className="bg-accent text-accent-foreground hover:opacity-90">
            <Plus className="size-4" />Schedule
          </Button>
        </div>
      </div>

      {err && <div className="mb-3 rounded-[10px] border border-failed/40 bg-failed/10 px-3 py-2 text-[12.5px] text-failed">{err}</div>}

      {adding && (
        <div className="enter surface-highlight mb-4 space-y-2.5 rounded-[12px] border border-border bg-card p-3.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Meeting title" aria-label="Meeting title" />
            <Input type="datetime-local" value={startInput} onChange={(e) => setStartInput(e.target.value)} aria-label="Meeting date and time" />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location (optional)" aria-label="Meeting location" />
            <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Meeting link (https://…)" aria-label="Meeting URL" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            <Button onClick={create}>Save meeting</Button>
          </div>
        </div>
      )}

      {upcoming.length === 0 ? (
        <div className="surface-highlight flex flex-1 flex-col items-center justify-center rounded-[12px] border border-border bg-card p-8 text-center">
          <CalIcon className="mb-2.5 size-6 text-faint" />
          <div className="text-[14px] font-medium">No upcoming meetings</div>
          <p className="mt-1 max-w-[360px] text-[12.5px] text-faint">
            Connect Google Calendar or paste your Google Calendar private `.ics` URL in Settings, or schedule a meeting above.
          </p>
        </div>
      ) : (
        <div className="surface-highlight divide-y divide-border overflow-hidden rounded-[12px] border border-border bg-card">
          {upcoming.map((ev) => (
            <div key={ev.id} className="flex items-center gap-3.5 px-4 py-3.5">
              <div className="w-[74px] shrink-0 rounded-[8px] border border-border bg-raised px-2 py-1.5 text-center">
                <div className="text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
                  {new Date(ev.startAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </div>
                <div className="text-[12.5px] font-semibold tabular-nums">
                  {new Date(ev.startAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium">{ev.title}</span>
                  <span className="rounded-[5px] border border-border bg-raised px-1.5 py-0.5 text-[10px] uppercase text-muted">{ev.source}</span>
                </div>
                {ev.location && (
                  <div className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] text-faint">
                    <MapPin className="size-3" />{ev.location}
                  </div>
                )}
              </div>
              {ev.meetingLink && (
                <Button variant="secondary" size="sm" onClick={() => window.open(ev.meetingLink, '_blank')}>
                  <ExternalLink className="size-3.5" />Join
                </Button>
              )}
              <Button variant="ghost" size="icon" className="size-8 rounded-[7px] text-faint hover:text-failed" aria-label={`Delete ${ev.title}`}
                onClick={() => void window.assissbot.calendarDelete(ev.id).then(load)}>
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
