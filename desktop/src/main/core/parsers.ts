// Pure TypeScript parsers for RFC 5545 .ics feeds and email task/meeting extraction.
import type { CalendarEvent, ExtractedMailMeeting, ExtractedMailTask } from '@shared/types'
import { redact } from './sensitive'

function parseIcsDate(raw: string): number | null {
  const val = raw.trim()
  const dt = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/)
  if (dt) {
    const [, y, m, d, H, M, S, z] = dt
    if (z === 'Z') return Date.UTC(+y, +m - 1, +d, +H, +M, +S)
    return new Date(+y, +m - 1, +d, +H, +M, +S).getTime()
  }
  const day = val.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (day) {
    const [, y, m, d] = day
    return new Date(+y, +m - 1, +d, 9, 0, 0).getTime()
  }
  const parsed = Date.parse(val)
  return Number.isFinite(parsed) ? parsed : null
}

function unescapeIcs(s: string): string {
  return s.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim()
}

export function extractMeetingLink(text: string): string | undefined {
  const m = text.match(/https:\/\/(?:meet\.google\.com\/[a-z-]+|[\w.-]*zoom\.us\/j\/[\w?=&-]+|teams\.microsoft\.com\/l\/meetup-join\/[^\s>)]+)/i)
  return m?.[0]
}

export function parseIcsEvents(icsText: string): Omit<CalendarEvent, 'remindedLead' | 'remindedStart'>[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '')
  const lines = unfolded.split(/\r?\n/)
  const out: Omit<CalendarEvent, 'remindedLead' | 'remindedStart'>[] = []
  let cur: Record<string, string> | null = null

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue }
    if (line === 'END:VEVENT') {
      if (cur && cur.SUMMARY && cur.DTSTART) {
        const startAt = parseIcsDate(cur.DTSTART)
        if (startAt !== null) {
          const endAt = cur.DTEND ? parseIcsDate(cur.DTEND) ?? startAt + 3600_000 : startAt + 3600_000
          const desc = cur.DESCRIPTION ? unescapeIcs(cur.DESCRIPTION) : ''
          const loc = cur.LOCATION ? unescapeIcs(cur.LOCATION) : ''
          const link = extractMeetingLink(`${loc}\n${desc}\n${cur.URL ?? ''}`)
          out.push({
            id: `ics:${cur.UID || `${startAt}:${cur.SUMMARY}`}`,
            title: redact(unescapeIcs(cur.SUMMARY)).slice(0, 160),
            startAt,
            endAt,
            location: loc ? redact(loc).slice(0, 160) : undefined,
            meetingLink: link,
            description: desc ? redact(desc).slice(0, 500) : undefined,
            source: 'ics'
          })
        }
      }
      cur = null
      continue
    }
    if (!cur) continue
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).split(';')[0].toUpperCase()
    const val = line.slice(idx + 1)
    if (!cur[key]) cur[key] = val
  }
  return out
}

export function extractFromEmail(input: { subject: string; body: string; date: number }): {
  extractedTasks: ExtractedMailTask[]
  extractedMeetings: ExtractedMailMeeting[]
} {
  const combined = `${input.subject}\n${input.body}`
  const extractedTasks: ExtractedMailTask[] = []
  const extractedMeetings: ExtractedMailMeeting[] = []

  const link = extractMeetingLink(combined)
  const hasMeetingSignal = !!link || /\b(meeting|sync|standup|call|interview|webinar|calendar invite|invitation|zoom|google meet|teams)\b/i.test(combined)

  let detectedTime: number | undefined
  const iso = combined.match(/\b(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}:\d{2}(?:\s?[AP]M)?))?/i)
  const monthDay = combined.match(/\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:,?\s+\d{4})?)(?:\s+(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:AM|PM)?))?/i)
  const timeOnly = combined.match(/\b(?:at\s+)(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/i)

  if (iso) {
    const ts = Date.parse(`${iso[1]}${iso[2] ? ' ' + iso[2] : ' 09:00'}`)
    if (Number.isFinite(ts)) detectedTime = ts
  } else if (monthDay) {
    const yr = new Date(input.date || Date.now()).getFullYear()
    const rawDate = /\d{4}/.test(monthDay[1]) ? monthDay[1] : `${monthDay[1]}, ${yr}`
    const ts = Date.parse(`${rawDate} ${monthDay[2] ?? '9:00 AM'}`)
    if (Number.isFinite(ts)) detectedTime = ts
  } else if (/\btomorrow\b/i.test(combined)) {
    const d = new Date(input.date || Date.now())
    d.setDate(d.getDate() + 1)
    const hr = timeOnly ? ((+timeOnly[1] % 12) + (/pm/i.test(timeOnly[3]) ? 12 : 0)) : 10
    const mn = timeOnly?.[2] ? +timeOnly[2] : 0
    d.setHours(hr, mn, 0, 0)
    detectedTime = d.getTime()
  }

  if (hasMeetingSignal) {
    extractedMeetings.push({
      title: redact(input.subject || 'Meeting from email').slice(0, 140),
      startAt: detectedTime ?? (input.date + 3600_000),
      meetingLink: link
    })
  }

  const lines = combined.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 6 && l.length < 220)
  for (const line of lines) {
    if (/\b(please|kindly|submit|review|complete|reply|send|prepare|pay|renew|confirm|due|deadline|action required|follow up|todo)\b/i.test(line)) {
      const cleaned = redact(line.replace(/^[-*•\d.)\s]+/, '')).slice(0, 140)
      if (cleaned && !extractedTasks.some((t) => t.title === cleaned)) {
        extractedTasks.push({ title: cleaned, dueAt: detectedTime })
      }
      if (extractedTasks.length >= 3) break
    }
  }
  if (!extractedTasks.length && /\b(due|deadline|submit|action required|invoice|reminder|task)\b/i.test(input.subject)) {
    extractedTasks.push({ title: redact(input.subject).slice(0, 140), dueAt: detectedTime })
  }

  return { extractedTasks, extractedMeetings }
}
