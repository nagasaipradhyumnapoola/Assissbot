// Unified Mail service: Gmail API (if Google connected) or direct TLS IMAP/SMTP (App Password).
// Zero native dependencies; secrets stay encrypted in safeStorage.
import { connect as tlsConnect, type TLSSocket } from 'node:tls'
import type { MailMessage } from '@shared/types'
import { getSecret, getSettings } from './settings'
import { extractFromEmail, personal } from './personal'
import { fetchGmailMessages, sendGmailMessage } from './google'
import { logs } from './logs'
import { redact } from './sensitive'

function imapEscape(v: string): string {
  return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

async function withTls(host: string, port: number, fn: (sock: TLSSocket, readUntil: (done: (buf: string) => boolean) => Promise<string>) => Promise<void>) {
  return new Promise<void>((resolve, reject) => {
    const sock = tlsConnect({ host, port, rejectUnauthorized: true, servername: host })
    let buffer = ''
    let waiter: { check: (b: string) => boolean; res: (s: string) => void; rej: (e: Error) => void; timer: NodeJS.Timeout } | null = null

    const cleanup = () => {
      try { sock.destroy() } catch { /* ignore */ }
    }

    sock.setTimeout(15_000)
    sock.on('timeout', () => {
      waiter?.rej(new Error('Mail server timed out.'))
      cleanup()
    })
    sock.on('error', (e) => {
      waiter?.rej(e)
      cleanup()
      reject(e)
    })
    sock.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      if (waiter && waiter.check(buffer)) {
        const w = waiter
        const out = buffer
        waiter = null
        buffer = ''
        clearTimeout(w.timer)
        w.res(out)
      }
    })

    const readUntil = (check: (b: string) => boolean) =>
      new Promise<string>((res, rej) => {
        if (check(buffer)) {
          const out = buffer
          buffer = ''
          return res(out)
        }
        const timer = setTimeout(() => {
          waiter = null
          rej(new Error('Timed out waiting for mail server response.'))
        }, 15_000)
        waiter = { check, res, rej, timer }
      })

    sock.once('secureConnect', () => {
      fn(sock, readUntil)
        .then(() => { cleanup(); resolve() })
        .catch((e) => { cleanup(); reject(e) })
    })
  })
}

async function fetchImapInbox(maxResults = 12): Promise<MailMessage[]> {
  const s = getSettings()
  const user = s.mailAddress.trim()
  const pass = getSecret('mailPassword').trim()
  if (!user || !pass) throw new Error('Enter your email address and App Password in Settings → Mail.')
  const out: MailMessage[] = []

  await withTls(s.imapHost.trim() || 'imap.gmail.com', s.imapPort || 993, async (sock, readUntil) => {
    const cmd = async (tag: string, line: string) => {
      sock.write(`${tag} ${line}\r\n`)
      const resp = await readUntil((b) => new RegExp(`^${tag} (OK|NO|BAD)`, 'm').test(b))
      if (new RegExp(`^${tag} (NO|BAD)`, 'm').test(resp)) throw new Error(`IMAP error on ${line.split(' ')[0]}`)
      return resp
    }

    await readUntil((b) => /\r?\n/.test(b)) // greeting
    await cmd('A1', `LOGIN ${imapEscape(user)} ${imapEscape(pass)}`)
    const sel = await cmd('A2', 'SELECT INBOX')
    const existsM = sel.match(/\*\s+(\d+)\s+EXISTS/i)
    const total = existsM ? Number(existsM[1]) : 0
    if (total > 0) {
      const start = Math.max(1, total - maxResults + 1)
      const fetched = await cmd('A3', `FETCH ${start}:${total} (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)] BODY.PEEK[TEXT]<0.1000>)`)
      const blocks = fetched.split(/\*\s+\d+\s+FETCH\s+/i).slice(1)
      let idx = 0
      for (const blk of blocks.reverse()) {
        const from = blk.match(/^From:\s*(.+)$/im)?.[1]?.trim() ?? 'Unknown'
        const subject = blk.match(/^Subject:\s*(.+)$/im)?.[1]?.trim() ?? '(no subject)'
        const dateRaw = blk.match(/^Date:\s*(.+)$/im)?.[1]?.trim() ?? ''
        const date = Date.parse(dateRaw) || Date.now()
        const bodyStart = blk.indexOf('\r\n\r\n')
        const rawBody = bodyStart >= 0 ? blk.slice(bodyStart + 4).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() : ''
        const cleanSub = redact(subject).slice(0, 180)
        const snippet = redact(rawBody).slice(0, 350)
        const extracted = extractFromEmail({ subject: cleanSub, body: snippet, date })
        out.push({
          id: `imap:${start + idx}:${date}`,
          from: redact(from).slice(0, 120),
          subject: cleanSub,
          snippet,
          date,
          source: 'imap',
          ...extracted
        })
        idx++
      }
    }
    await cmd('A4', 'LOGOUT').catch(() => undefined)
  })

  personal.setMail(out)
  logs.add('mail', 'ok', `Synced ${out.length} emails via IMAP`)
  return out
}

async function sendSmtpMail(to: string, subject: string, bodyText: string): Promise<void> {
  const s = getSettings()
  const user = s.mailAddress.trim()
  const pass = getSecret('mailPassword').trim()
  if (!user || !pass) throw new Error('Enter your email address and App Password in Settings → Mail.')

  await withTls(s.smtpHost.trim() || 'smtp.gmail.com', s.smtpPort || 465, async (sock, readUntil) => {
    const step = async (line: string, expectPrefix: string) => {
      if (line) sock.write(`${line}\r\n`)
      const r = await readUntil((b) => /\r?\n$/.test(b) && /^\d{3}[ -]/m.test(b))
      if (!r.trimStart().startsWith(expectPrefix)) throw new Error(`SMTP error: ${r.trim().slice(0, 120)}`)
      return r
    }
    await step('', '220')
    await step('EHLO assissbot.local', '250')
    await step('AUTH LOGIN', '334')
    await step(Buffer.from(user).toString('base64'), '334')
    await step(Buffer.from(pass).toString('base64'), '235')
    await step(`MAIL FROM:<${user}>`, '250')
    await step(`RCPT TO:<${to}>`, '250')
    await step('DATA', '354')
    const msg = [`From: <${user}>`, `To: <${to}>`, `Subject: ${subject}`, 'Content-Type: text/plain; charset=utf-8', '', bodyText, '.'].join('\r\n')
    await step(msg, '250')
    await step('QUIT', '221').catch(() => undefined)
  })
  logs.add('mail', 'ok', `Sent email via SMTP to ${to}`)
}

export async function syncMail(maxResults = 15): Promise<MailMessage[]> {
  const s = getSettings()
  if (s.googleConnected) return fetchGmailMessages(maxResults)
  if (s.mailAddress && getSecret('mailPassword')) return fetchImapInbox(maxResults)
  throw new Error('Connect Google (OAuth) or enter Mail (IMAP + App Password) in Settings.')
}

export async function sendEmailDirect(to: string, subject: string, body: string): Promise<void> {
  const s = getSettings()
  if (s.googleConnected) return sendGmailMessage(to, subject, body)
  if (s.mailAddress && getSecret('mailPassword')) return sendSmtpMail(to, subject, body)
  throw new Error('No mail account connected. Configure Gmail or IMAP/SMTP in Settings.')
}
