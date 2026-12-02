// Google Calendar & Gmail OAuth 2.0 PKCE + Private .ics Calendar Sync.
// Tokens are stored encrypted in Electron safeStorage (DPAPI on Windows / Keychain on macOS).
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { shell } from 'electron'
import type { CalendarEvent, MailMessage } from '@shared/types'
import { getSecret, getSettings, setSecret, updateSettings } from './settings'
import { extractFromEmail, extractMeetingLink, parseIcsEvents, personal } from './personal'
import { logs } from './logs'
import { redact } from './sensitive'

interface GoogleTokens {
  access_token: string
  refresh_token?: string
  expires_at: number
  email?: string
}

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email'
].join(' ')

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

function readTokens(): GoogleTokens | null {
  const raw = getSecret('googleTokens')
  if (!raw) return null
  try { return JSON.parse(raw) as GoogleTokens } catch { return null }
}

function saveTokens(t: GoogleTokens | null) {
  setSecret('googleTokens', t ? JSON.stringify(t) : '')
  updateSettings({ googleConnected: !!t, googleEmail: t?.email ?? '' })
}

export async function connectGoogle(): Promise<{ ok: boolean; email?: string; error?: string }> {
  const clientId = getSettings().googleClientId.trim()
  if (!clientId) return { ok: false, error: 'Enter your Google OAuth Client ID in Settings first.' }
  const clientSecret = getSecret('googleClientSecret').trim()
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))

  return new Promise((resolve) => {
    const srv = createServer()
    let settled = false
    const done = (r: { ok: boolean; email?: string; error?: string }) => {
      if (settled) return
      settled = true
      try { srv.close() } catch { /* ignore */ }
      resolve(r)
    }

    const timer = setTimeout(() => done({ ok: false, error: 'Google sign-in timed out after 2 minutes.' }), 120_000)

    srv.on('request', async (req, res) => {
      try {
        const u = new URL(req.url ?? '/', 'http://127.0.0.1')
        if (u.pathname !== '/callback') { res.writeHead(404).end(); return }
        if (u.searchParams.get('state') !== state) {
          res.writeHead(400).end('Invalid OAuth state.')
          clearTimeout(timer)
          return done({ ok: false, error: 'OAuth state mismatch.' })
        }
        const err = u.searchParams.get('error')
        const code = u.searchParams.get('code')
        if (err || !code) {
          res.writeHead(400).end('Authorization declined.')
          clearTimeout(timer)
          return done({ ok: false, error: err || 'Authorization cancelled.' })
        }
        const port = (srv.address() as { port: number }).port
        const redirectUri = `http://127.0.0.1:${port}/callback`
        const body = new URLSearchParams({
          code,
          client_id: clientId,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: verifier
        })
        if (clientSecret) body.set('client_secret', clientSecret)

        const tokRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString()
        })
        const tokJson = (await tokRes.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string }
        if (!tokRes.ok || !tokJson.access_token) {
          res.writeHead(500).end('Failed to complete Google sign-in. You may close this tab.')
          clearTimeout(timer)
          return done({ ok: false, error: tokJson.error_description || 'Token exchange failed.' })
        }

        let email = ''
        try {
          const ui = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
            headers: { Authorization: `Bearer ${tokJson.access_token}` }
          })
          const uij = (await ui.json()) as { email?: string }
          email = uij.email ?? ''
        } catch { /* optional */ }

        saveTokens({
          access_token: tokJson.access_token,
          refresh_token: tokJson.refresh_token,
          expires_at: Date.now() + ((tokJson.expires_in ?? 3600) - 60) * 1000,
          email
        })
        logs.add('calendar', 'ok', `Connected Google account${email ? ` (${email})` : ''}`)
        res.writeHead(200, { 'Content-Type': 'text/html' }).end(
          '<html><body style="font-family:system-ui;background:#09090b;color:#fafafa;padding:40px"><h2>Assissbot connected to Google</h2><p>You can close this browser tab and return to Assissbot.</p></body></html>'
        )
        clearTimeout(timer)
        done({ ok: true, email })
      } catch (e) {
        clearTimeout(timer)
        done({ ok: false, error: (e as Error).message })
      }
    })

    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as { port: number }).port
      const redirectUri = `http://127.0.0.1:${port}/callback`
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      authUrl.searchParams.set('client_id', clientId)
      authUrl.searchParams.set('redirect_uri', redirectUri)
      authUrl.searchParams.set('response_type', 'code')
      authUrl.searchParams.set('scope', SCOPES)
      authUrl.searchParams.set('code_challenge', challenge)
      authUrl.searchParams.set('code_challenge_method', 'S256')
      authUrl.searchParams.set('access_type', 'offline')
      authUrl.searchParams.set('prompt', 'consent')
      authUrl.searchParams.set('state', state)
      void shell.openExternal(authUrl.toString())
    })
  })
}

export function disconnectGoogle() {
  saveTokens(null)
  logs.add('calendar', 'info', 'Disconnected Google account')
}

async function getAccessToken(): Promise<string> {
  const t = readTokens()
  if (!t) throw new Error('Google account is not connected.')
  if (Date.now() < t.expires_at) return t.access_token
  if (!t.refresh_token) throw new Error('Google session expired — reconnect in Settings.')
  const clientId = getSettings().googleClientId.trim()
  const clientSecret = getSecret('googleClientSecret').trim()
  const body = new URLSearchParams({
    client_id: clientId,
    refresh_token: t.refresh_token,
    grant_type: 'refresh_token'
  })
  if (clientSecret) body.set('client_secret', clientSecret)
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  })
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string }
  if (!res.ok || !json.access_token) throw new Error(json.error_description || 'Could not refresh Google token.')
  saveTokens({ ...t, access_token: json.access_token, expires_at: Date.now() + ((json.expires_in ?? 3600) - 60) * 1000 })
  return json.access_token
}

export async function syncGoogleCalendar(): Promise<CalendarEvent[]> {
  const token = await getAccessToken()
  const timeMin = new Date(Date.now() - 12 * 3600_000).toISOString()
  const timeMax = new Date(Date.now() + 30 * 86400_000).toISOString()
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=50&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`Google Calendar returned HTTP ${res.status}`)
  const json = (await res.json()) as {
    items?: {
      id: string
      summary?: string
      location?: string
      description?: string
      hangoutLink?: string
      start?: { dateTime?: string; date?: string }
      end?: { dateTime?: string; date?: string }
    }[]
  }
  const parsed = (json.items ?? [])
    .map((ev) => {
      const startAt = Date.parse(ev.start?.dateTime ?? (ev.start?.date ? `${ev.start.date}T09:00:00` : ''))
      const endAt = Date.parse(ev.end?.dateTime ?? (ev.end?.date ? `${ev.end.date}T10:00:00` : ''))
      if (!Number.isFinite(startAt)) return null
      const link = ev.hangoutLink || extractMeetingLink(`${ev.location ?? ''}\n${ev.description ?? ''}`)
      return {
        id: `google:${ev.id}`,
        title: redact(ev.summary || 'Untitled event').slice(0, 160),
        startAt,
        endAt: Number.isFinite(endAt) ? endAt : startAt + 3600_000,
        location: ev.location ? redact(ev.location).slice(0, 160) : undefined,
        meetingLink: link,
        description: ev.description ? redact(ev.description).slice(0, 500) : undefined,
        source: 'google' as const
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  logs.add('calendar', 'ok', `Synced ${parsed.length} events from Google Calendar`)
  return personal.upsertSyncedEvents('google', parsed)
}

export async function createGoogleCalendarEvent(input: { title: string; startAt: number; endAt?: number; location?: string; description?: string }): Promise<CalendarEvent> {
  const token = await getAccessToken()
  const endAt = input.endAt ?? input.startAt + 3600_000
  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      summary: input.title,
      location: input.location,
      description: input.description,
      start: { dateTime: new Date(input.startAt).toISOString() },
      end: { dateTime: new Date(endAt).toISOString() }
    }),
    signal: AbortSignal.timeout(15_000)
  })
  if (!res.ok) throw new Error(`Google Calendar create failed (HTTP ${res.status})`)
  const ev = (await res.json()) as { id: string }
  const created: CalendarEvent = {
    id: `google:${ev.id}`,
    title: redact(input.title),
    startAt: input.startAt,
    endAt,
    location: input.location,
    description: input.description,
    source: 'google'
  }
  await syncGoogleCalendar().catch(() => undefined)
  logs.add('calendar', 'ok', `Created Google Calendar event: ${created.title}`)
  return created
}

export async function syncIcsCalendar(rawUrl?: string): Promise<CalendarEvent[]> {
  const url = (rawUrl ?? getSettings().calendarIcsUrl).trim()
  if (!url) return personal.listEvents()
  if (!/^https:\/\//i.test(url)) throw new Error('Calendar iCal (.ics) feed URL must start with https://')
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`iCal feed returned HTTP ${res.status}`)
  const text = await res.text()
  const now = Date.now() - 12 * 3600_000
  const max = Date.now() + 60 * 86400_000
  const parsed = parseIcsEvents(text).filter((e) => e.startAt >= now && e.startAt <= max)
  logs.add('calendar', 'ok', `Synced ${parsed.length} events from iCal feed`)
  return personal.upsertSyncedEvents('ics', parsed)
}

export async function fetchGmailMessages(maxResults = 15): Promise<MailMessage[]> {
  const token = await getAccessToken()
  const listRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}&q=in:inbox`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000)
  })
  if (!listRes.ok) throw new Error(`Gmail returned HTTP ${listRes.status}`)
  const listJson = (await listRes.json()) as { messages?: { id: string }[] }
  const ids = (listJson.messages ?? []).slice(0, maxResults).map((m) => m.id)
  const out: MailMessage[] = []
  for (const id of ids) {
    const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000)
    })
    if (!r.ok) continue
    const msg = (await r.json()) as { id: string; snippet?: string; internalDate?: string; payload?: { headers?: { name: string; value: string }[] } }
    const h = (name: string) => msg.payload?.headers?.find((x) => x.name.toLowerCase() === name)?.value ?? ''
    const subject = redact(h('subject') || '(no subject)').slice(0, 180)
    const snippet = redact(msg.snippet || '').slice(0, 400)
    const date = Number(msg.internalDate) || Date.parse(h('date')) || Date.now()
    const extracted = extractFromEmail({ subject, body: snippet, date })
    out.push({
      id: `gmail:${msg.id}`,
      from: redact(h('from') || 'Unknown').slice(0, 120),
      subject,
      snippet,
      date,
      source: 'google',
      ...extracted
    })
  }
  personal.setMail(out)
  logs.add('mail', 'ok', `Synced ${out.length} emails from Gmail`)
  return out
}

export async function sendGmailMessage(to: string, subject: string, bodyText: string): Promise<void> {
  const token = await getAccessToken()
  const raw = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    bodyText
  ].join('\r\n')
  const encoded = b64url(Buffer.from(raw, 'utf8'))
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: encoded }),
    signal: AbortSignal.timeout(15_000)
  })
  if (!res.ok) throw new Error(`Gmail send failed (HTTP ${res.status})`)
  logs.add('mail', 'ok', `Sent email via Gmail to ${to}`)
}
