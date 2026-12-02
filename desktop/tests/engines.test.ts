import { describe, expect, it } from 'vitest'
import type { ScreenElement, ScreenObservation } from '@shared/types'
import { diff, narrate, parseMoney } from '../src/main/core/delta'
import { authorize, classify, normalizeKeys, signature } from '../src/main/core/policy'
import { match, workflowName } from '../src/main/core/router'
import { describeStep, replayPrompt, stepsNeedingOk } from '../src/main/core/teach'
import { isPrivate, isSensitive, redact } from '../src/main/core/sensitive'
import { extractFromEmail, parseIcsEvents } from '../src/main/core/parsers'

const el = (key: string, label: string, extra: Partial<ScreenElement> = {}): ScreenElement => ({
  key, runtimeId: key, role: 'text', label, value: '', bounds: [0, 0, 10, 10], enabled: true, focused: false,
  invokable: false, editable: false, scrollable: false, checked: false, selected: false, ...extra
})
const obs = (v: number, elements: ScreenElement[], process = 'brave', title = 'Checkout'): ScreenObservation =>
  ({ version: v, hwnd: 1, process, title, timestamp: v, elements, private: false })

describe('Delta engine', () => {
  it('announces a checkout price increase with the difference (scenario 31)', () => {
    const d = diff(obs(1, [el('aid:total#1', 'Total ₹199')]), obs(2, [el('aid:total#1', 'Total ₹239')]))
    const price = d.changes.find((c) => c.kind === 'price')!
    expect(price.importance).toBe('high')
    expect(price.description).toContain('₹199')
    expect(price.description).toContain('+₹40')
    expect(narrate(d).startsWith('Total increased')).toBe(true)
  })
  it('suppresses unchanged screens (scenario 29)', () => {
    expect(diff(obs(1, [el('a', 'x')]), obs(2, [el('a', 'x')])).changes).toHaveLength(0)
  })
  it('flags errors and dialogs as high importance', () => {
    const d = diff(obs(1, [el('a', 'Amount')]), obs(2, [el('a', 'Amount'), el('b', 'Payment failed: insufficient balance'), el('c', 'Are you sure?', { role: 'dialog' })]))
    const kinds = d.changes.filter((c) => c.importance === 'high').map((c) => c.kind)
    expect(kinds).toContain('error')
    expect(kinds).toContain('dialog')
  })
  it('counts minor changes instead of dropping them (scenario 30)', () => {
    const d = diff(obs(1, [el('a', 'A')]), obs(2, [el('a', 'A'), ...[1, 2, 3, 4, 5].map((i) => el(`n${i}`, `x${i}`))]))
    expect(narrate(d, 3)).toContain('2 more minor changes')
  })
  it('ignores moved elements', () => {
    expect(diff(obs(1, [el('rt:1', 'Settings')]), obs(2, [el('rt:9', 'Settings')])).changes).toHaveLength(0)
  })
  it('parses rupee formats', () => {
    expect(parseMoney('Rs. 1,299')!.amount).toBe(1299)
    expect(parseMoney('INR 50')!.symbol).toBe('₹')
  })
})

describe('Authorization policy', () => {
  const notepad = { process: 'notepad', title: 'Untitled - Notepad' }
  it('consequential actions always need confirmation at every autonomy level', () => {
    for (const level of ['guide', 'assist', 'delegate'] as const) {
      expect(authorize('files', { action: 'delete', name: 'a.txt' }, level, false).decision).toBe('confirm')
    }
  })
  it('clicking Send/Pay/Delete through screen control is consequential', () => {
    expect(classify('screen', { action: 'click', target: 'Send' }, { process: 'whatsapp', targetLabel: 'Send' })).toBe('consequential')
    expect(classify('screen', { action: 'click', target: 'Place order' }, { process: 'chrome', title: 'Amazon', targetLabel: 'Place order' })).toBe('consequential')
    expect(classify('screen', { action: 'click', target: 'File' }, { ...notepad, targetLabel: 'File' })).toBe('reversible')
  })
  it('terminals and system settings: every interaction is consequential, leaving is not', () => {
    expect(classify('screen', { action: 'type', text: 'rm -rf' }, { process: 'WindowsTerminal' })).toBe('consequential')
    expect(classify('screen', { action: 'key', keys: 'enter' }, { process: 'powershell' })).toBe('consequential')
    expect(classify('screen', { action: 'click', target: 'Bluetooth' }, { process: 'SystemSettings' })).toBe('consequential')
    expect(classify('screen', { action: 'back' }, { process: 'cmd' })).toBe('reversible')
  })
  it('Enter in a chat or a shop is consequential; Enter in Notepad is not', () => {
    expect(classify('screen', { action: 'key', keys: 'Enter' }, { process: 'Telegram' })).toBe('consequential')
    expect(classify('screen', { action: 'key', keys: 'enter' }, { process: 'chrome', title: 'Gmail - Inbox' })).toBe('consequential')
    expect(classify('screen', { action: 'key', keys: 'enter' }, notepad)).toBe('reversible') // editor
    expect(classify('screen', { action: 'key', keys: 'alt+f4' }, notepad)).toBe('consequential')
  })
  it('unknown foreground or ambiguous targets fail safe', () => {
    expect(classify('screen', { action: 'click', target: 'OK' }, {})).toBe('consequential')
    expect(classify('screen', { action: 'click', target: 'OK' }, { ...notepad, ambiguous: true })).toBe('consequential')
  })
  it('guide mode only reads on its own', () => {
    expect(authorize('screen', { action: 'read' }, 'guide', false, notepad).decision).toBe('allow')
    expect(authorize('open_app', { name: 'Notepad' }, 'guide', false).decision).toBe('confirm')
    expect(authorize('open_app', { name: 'Notepad' }, 'assist', false).decision).toBe('allow')
  })
  it('approval is bound to the exact target and content', () => {
    const a = signature('files', { action: 'write', name: 'a.txt', content: 'hi' })
    expect(a).toBe(signature('files', { content: 'hi', name: 'a.txt', action: 'write' }))
    expect(a).not.toBe(signature('files', { action: 'write', name: 'b.txt', content: 'hi' }))
    expect(signature('files', { action: 'x', __target: 'y' })).toBe(signature('files', { action: 'x' }))
  })
  it('liking, reposting, following and replying on social sites are consequential', () => {
    const x = { process: 'brave', title: 'Elon Musk (@elonmusk) / X' }
    expect(classify('screen', { action: 'click', target: 'Like' }, { ...x, targetLabel: '1.2K Likes. Like' })).toBe('consequential')
    expect(classify('screen', { action: 'click', target: 'Repost' }, { ...x, targetLabel: 'Repost' })).toBe('consequential')
    expect(classify('screen', { action: 'click', target: 'Follow' }, { ...x, targetLabel: 'Follow @elonmusk' })).toBe('consequential')
    // Navigation tabs that merely contain those words are not.
    expect(classify('screen', { action: 'click', target: 'Likes' }, { ...x, targetLabel: 'Likes' })).toBe('reversible')
    expect(classify('screen', { action: 'click', target: 'Replies' }, { ...x, targetLabel: 'Replies' })).toBe('reversible')
  })
  it('open_app accepts only plain app names', () => {
    expect(classify('open_app', { name: 'Notepad' })).toBe('reversible')
    expect(classify('open_app', { name: 'cmd.exe /c del' })).toBe('consequential')
    expect(classify('open_app', { name: 'ms-settings:' })).toBe('consequential')
    expect(classify('open_app', { name: 'C:\\Windows\\System32\\calc' })).toBe('consequential')
    expect(classify('open_app', { name: 'evil.bat' })).toBe('consequential')
  })
  it('keys are allowlisted, normalized, and win-combos are consequential', () => {
    const ctx = { process: 'chrome', title: 'Docs' }
    expect(classify('screen', { action: 'key', keys: 'Shift+Ctrl+Tab' }, ctx)).toBe('reversible')
    expect(classify('screen', { action: 'key', keys: 'win+r' }, ctx)).toBe('consequential')
    expect(classify('screen', { action: 'key', keys: 'ctrl+s' }, ctx)).toBe('consequential')
    expect(classify('screen', { action: 'key', keys: 'enter' }, ctx)).toBe('consequential')
    expect(classify('screen', { action: 'key', keys: 'enter' }, { ...ctx, focusedClass: 'OmniboxViewViews', focusedInWeb: false })).toBe('reversible')
    // A page element spoofing the class is inside web content → consequential.
    expect(classify('screen', { action: 'key', keys: 'enter' }, { ...ctx, focusedClass: 'OmniboxViewViews', focusedInWeb: true })).toBe('consequential')
    expect(classify('undo', {}, { undoRisk: 'consequential' })).toBe('consequential')
    // A web page cannot make Enter "safe" by labelling a field "search".
    expect(classify('screen', { action: 'key', keys: 'enter' }, { ...ctx, focusedClass: 'Chrome_RenderWidgetHostHWND' })).toBe('consequential')
    expect(classify('screen', { action: 'key', keys: 'enter' }, { process: 'code' })).toBe('consequential')
    expect(classify('screen', { action: 'key', keys: 'space' }, { process: 'notepad' })).toBe('reversible')
  })
  it('typing a newline outside an editor is consequential', () => {
    expect(classify('screen', { action: 'type', text: 'hi\n' }, { process: 'whatsapp' })).toBe('consequential')
    expect(classify('screen', { action: 'type', text: 'line1\nline2' }, { process: 'notepad' })).toBe('reversible')
    expect(classify('screen', { action: 'type', text: 'hello' }, { process: 'whatsapp' })).toBe('reversible')
  })
  it('private apps: any interaction is consequential even though the title is redacted', () => {
    const ctx = { process: 'chrome', title: 'Private app', private: true, targetLabel: 'Accounts' }
    expect(classify('screen', { action: 'click', target: 'Accounts' }, ctx)).toBe('consequential')
    expect(classify('screen', { action: 'scroll' }, ctx)).toBe('consequential')
    expect(classify('screen', { action: 'back' }, ctx)).toBe('reversible')
  })
  it('saving or forgetting memories needs confirmation; reading does not', () => {
    expect(classify('memory', { action: 'remember', key: 'k', value: 'v' })).toBe('consequential')
    expect(classify('memory', { action: 'forget', key: 'k' })).toBe('consequential')
    expect(classify('memory', { action: 'recall', key: 'k' })).toBe('safe')
  })
  it('open_url: searches and everyday sites open freely; any other site asks first', () => {
    expect(classify('open_url', { search: 'weather in Hyderabad' })).toBe('reversible')
    expect(classify('open_url', { url: 'https://x.com/elonmusk' })).toBe('reversible')
    expect(classify('open_url', { url: 'https://mail.google.com/' })).toBe('reversible')
    expect(classify('open_url', { url: 'https://evil.example/?d=secret' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://x.com.evil.example/' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://user:pw@x.com/' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://x.com:8443/' })).toBe('consequential')
    expect(classify('open_url', { url: 'http://x.com/' })).toBe('consequential')
    // a url always wins over a search, so a search cannot smuggle an unvetted url through
    expect(classify('open_url', { url: 'https://evil.example/', search: 'news' })).toBe('consequential')
  })
  it('open_url never auto-opens links that could carry data', () => {
    expect(classify('open_url', { url: 'https://www.google.com/url?q=https://evil.example' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://x.com/search?q=secret' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://x.com/home#secret' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://script.google.com/macros/s/abc/exec' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://docs.google.com/forms/d/x' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://gist.github.com/x' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://l.facebook.com/l.php' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://www.youtube.com/redirect' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://www.google.com/amp/s/evil.example/x' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://x.com/evil.example/secret' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://x.com/https:/evil' })).toBe('consequential')
    expect(classify('open_url', { url: 'https://en.wikipedia.org/wiki/Hyderabad' })).toBe('reversible')
    expect(classify('open_url', { url: 'https://www.amazon.in/' })).toBe('reversible')
  })
  it('during a replay only screen steps and app launches run without asking', () => {
    const ctx = { replaying: true }
    expect(classify('open_url', { url: 'https://x.com/' }, ctx)).toBe('consequential')
    expect(classify('ask_for_help', { problem: 'x' }, ctx)).toBe('consequential')
    expect(classify('copy_to_clipboard', { text: 'x' }, ctx)).toBe('consequential')
    expect(classify('open_app', { name: 'Notepad' }, ctx)).toBe('reversible')
  })
  it('unknown tools are consequential', () => {
    expect(classify('make_payment', { amount: 200 })).toBe('consequential')
  })
})

describe('Privacy', () => {
  it('banking pages and password managers are private', () => {
    expect(isPrivate('chrome', 'HDFC Bank NetBanking')).toBe(true)
    expect(isPrivate('KeePassXC', 'Passwords.kdbx')).toBe(true)
    expect(isPrivate('chrome', 'Amazon.in: Shopping')).toBe(false)
    expect(isSensitive('regedit', 'Registry Editor')).toBe(true)
  })
  it('redacts codes and API keys but keeps amounts', () => {
    expect(redact('Your OTP is 482913')).toBe('Your OTP is ••••')
    expect(redact('Total ₹1,299')).toBe('Total ₹1,299')
    expect(redact('839201', { force: true })).toBe('••••')
    expect(redact('key sk_abcdefghijklmnop1234')).toBe('key ••••')
    expect(redact('4821', { input: true })).toBe('•••• (hidden)')
  })
})

describe('Offline router (scenario 43)', () => {
  it('handles core commands in English and Hinglish', () => {
    expect(match('Stop!')).toEqual({ kind: 'stop' })
    expect(match('band karo')).toEqual({ kind: 'stop' })
    expect(match('what changed?')).toEqual({ kind: 'changed' })
    expect(match('Open Notepad')).toEqual({ kind: 'open', app: 'Notepad' })
    expect(match('YouTube kholo')).toEqual({ kind: 'open', app: 'Youtube' })
    expect(match('switch to chrome')).toEqual({ kind: 'focus', window: 'Chrome' })
    expect(match('Undo that')).toEqual({ kind: 'undo' })
    expect(classify('undo', {})).toBe('reversible')
    expect(match('What do you see?')).toEqual({ kind: 'look' })
    expect(match('Continue')).toEqual({ kind: 'resume' })
    expect(match('carry on please')).toEqual({ kind: 'resume' })
    expect(match('forget it')).toEqual({ kind: 'discard' })
    expect(match('I need help')).toEqual({ kind: 'handoff' })
    expect(match('read this letter')).toEqual({ kind: 'readDocument' })
    expect(match('read the screen')).toEqual({ kind: 'readAll' })
    expect(classify('read_document', {})).toBe('consequential')
    expect(classify('read_document', {}, { allowCameraImages: true })).toBe('reversible')
    expect(classify('ask_for_help', { problem: 'x' })).toBe('reversible')
    expect(match('continue the email to Ravi')).toBeNull()
    expect(classify('look_at_screen', {}, {})).toBe('consequential')
    expect(classify('look_at_screen', {}, { allowScreenImages: true })).toBe('reversible')
    expect(classify('notifications', {}, {})).toBe('consequential')
    expect(classify('notifications', {}, { allowNotificationContent: true })).toBe('safe')
  })
  it('never hijacks objectives', () => {
    expect(match('open WhatsApp and message Ravi')).toBeNull()
    expect(match('Pay Ravi two hundred rupees')).toBeNull()
    expect(match('open gmail and reply to Ana')).toBeNull()
  })
})

import { spokenAnswer, spokenApproval } from '../src/shared/voice'
describe('Voice approval', () => {
  it('needs the card code; a bare yes never approves', () => {
    expect(spokenApproval('yes', '472')).toBe(false)
    expect(spokenApproval('confirm 472', '472')).toBe(true)
    expect(spokenApproval('Confirm four seven two.', '472')).toBe(true)
    expect(spokenApproval('haan 472', '472')).toBe(true)
    expect(spokenApproval('confirm 473', '472')).toBe(false)
    expect(spokenApproval('confirm 472 and also delete everything', '472')).toBe(false)
    expect(spokenAnswer('confirm 999', '472')).toBe('wrong-code')
    expect(spokenAnswer('what is this', '472')).toBe('none')
  })
})

describe('Teach Once', () => {
  it('routes teach commands without hijacking normal ones', () => {
    expect(match('watch me as morning news')).toEqual({ kind: 'teachStart', name: 'morning news' })
    expect(match('watch me')).toEqual({ kind: 'teachStart', name: '' })
    expect(match('done teaching')).toEqual({ kind: 'teachStop' })
    expect(match('cancel teaching')).toEqual({ kind: 'teachCancel' })
    expect(match('what have you learned')).toEqual({ kind: 'listWorkflows' })
    expect(workflowName('run my morning news workflow')).toBe('morning news')
    expect(workflowName('start notepad')).toBe('notepad') // only replays if a workflow has that name
  })
  it('flags steps that will ask for confirmation on replay', () => {
    const wf = {
      id: 'x', name: 'reply', createdAt: 0, steps: [
        { kind: 'open' as const, process: 'brave', label: 'brave' },
        { kind: 'click' as const, process: 'brave', label: 'Reply' },
        { kind: 'type' as const, process: 'brave', label: 'Message', value: 'on my way' },
        { kind: 'click' as const, process: 'brave', label: 'Send' }
      ]
    }
    expect(stepsNeedingOk(wf)).toContain(4)
    expect(stepsNeedingOk(wf)).not.toContain(1)
    expect(describeStep(wf.steps[2])).toBe('In brave, type “on my way” into “Message”')
    expect(replayPrompt(wf)).toContain('"control": "Send"')
    expect(replayPrompt(wf)).toContain('<recorded_steps>')
  })
})

describe('Personal parsers & cross-platform policy', () => {
  it('parses RFC 5545 .ics calendar events including folded lines and meeting links', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:evt-1',
      'SUMMARY:Quarterly Product',
      ' Sync',
      'DTSTART:20261205T100000Z',
      'DTEND:20261205T110000Z',
      'LOCATION:https://meet.google.com/abc-defg-hij',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n')
    const events = parseIcsEvents(ics)
    expect(events).toHaveLength(1)
    expect(events[0].title).toBe('Quarterly ProductSync')
    expect(events[0].meetingLink).toBe('https://meet.google.com/abc-defg-hij')
    expect(events[0].startAt).toBe(Date.UTC(2026, 11, 5, 10, 0, 0))
  })

  it('extracts upcoming meetings and action tasks from emails', () => {
    const res = extractFromEmail({
      subject: 'Design review meeting tomorrow at 3:30 PM',
      body: 'Join at https://meet.google.com/xyz-abcd-efg\nPlease submit the revised mockups before noon.',
      date: new Date('2026-12-02T09:00:00Z').getTime()
    })
    expect(res.extractedMeetings).toHaveLength(1)
    expect(res.extractedMeetings[0].meetingLink).toBe('https://meet.google.com/xyz-abcd-efg')
    expect(res.extractedTasks.some((t) => /submit the revised mockups/i.test(t.title))).toBe(true)
  })

  it('gates external mail sending and calendar creation while supporting macOS Command keys', () => {
    expect(classify('mail', { action: 'send', to: 'a@b.com', subject: 'Hi' })).toBe('consequential')
    expect(classify('mail', { action: 'draft', to: 'a@b.com' })).toBe('reversible')
    expect(classify('calendar', { action: 'create_event', title: 'Sync' })).toBe('consequential')
    expect(classify('calendar', { action: 'upcoming' })).toBe('safe')
    expect(classify('planner', { action: 'add', title: 'Read docs' })).toBe('reversible')
    expect(normalizeKeys('Command+C')).toBe('cmd+c')
    expect(classify('screen', { action: 'key', keys: 'Command+C' }, { process: 'safari' })).toBe('reversible')
    expect(isSensitive('terminal', 'zsh')).toBe(true)
    expect(isPrivate('keychain access', 'Passwords')).toBe(true)
    expect(match('hey bot open notepad')).toEqual({ kind: 'open', app: 'Notepad' })
    expect(match('stop bot')).toEqual({ kind: 'stop' })
  })
})
