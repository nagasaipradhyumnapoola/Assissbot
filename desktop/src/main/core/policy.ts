// Assissbot Execution Engine — deterministic authorization policy.
// The AI only PROPOSES tool calls; this local policy decides before anything runs.
// It never depends on which AI provider is active. Consequential actions ALWAYS need
// the user's explicit confirmation, at every autonomy level.
import type { ActionRisk, AutonomyLevel, Decision } from '@shared/types'
import { isBrowser, isCommerce, isMessaging, isSensitive } from './sensitive'

export interface ActionContext {
  process?: string | null
  title?: string | null
  /** Window belongs to a private app (banking, payments, passwords). Its title is redacted, so this
   *  flag — not the title — is what the policy must use. */
  private?: boolean
  /** Focused control's native class / automation id (for Enter in a browser address bar). */
  focusedClass?: string | null
  /** User allowed sending window pictures for description without asking each time. */
  allowScreenImages?: boolean
  allowCameraImages?: boolean
  /** A taught workflow is being replayed: its recorded labels came from screens, not from the user. */
  replaying?: boolean
  allowNotificationContent?: boolean
  focusedAutomationId?: string | null
  /** Focused element is inside web page content (verified by the helper). Unknown ⇒ treated as true. */
  focusedInWeb?: boolean | null
  /** Risk of the action an "undo" would reverse. */
  undoRisk?: ActionRisk | null
  /** Label of the element a click/type will hit (resolved from the live screen). */
  targetLabel?: string | null
  /** The query matched several distinct elements. */
  ambiguous?: boolean
}

export interface PolicyResult { risk: ActionRisk; decision: Decision; reason: string }

type Input = Record<string, unknown>

const CONSEQUENTIAL_VERBS =
  /\b(send|pay|payment|transfer|confirm|buy|purchase|order|place order|checkout|book|submit|post|publish|share|delete|remove|uninstall|install|approve|accept|sign|subscribe|donate|withdraw|deposit|unlock|reset|erase|format|block|report|call|reply all|forward|discard|empty trash|sign out|log out|like|unlike|repost|retweet|quote|follow|unfollow|reply|comment|react|upvote|downvote|endorse|connect|join|mute|tweet)\b/i

/** Key combos that only navigate, select or edit locally. Everything else is consequential. */
const REVERSIBLE_KEYS = new Set([
  'tab', 'shift+tab', 'up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown', 'esc', 'escape',
  'ctrl+c', 'ctrl+v', 'ctrl+x', 'ctrl+a', 'ctrl+z', 'ctrl+y', 'ctrl+f', 'ctrl+l', 'ctrl+t', 'ctrl+tab', 'ctrl+shift+tab',
  'cmd+c', 'cmd+v', 'cmd+x', 'cmd+a', 'cmd+z', 'cmd+f', 'cmd+l', 'cmd+t', 'cmd+left', 'cmd+right', 'cmd+r',
  'alt+left', 'alt+right', 'f5', 'ctrl+r', 'ctrl+home', 'ctrl+end', 'backspace', 'f6', 'ctrl+k', 'ctrl+e'
])
/** Apps where Enter / a newline just edits a document. */
// Plain document editors only — no IDEs or tools with built-in terminals.
const EDITORS = new Set(['notepad', 'notepad++', 'wordpad', 'winword', 'onenote', 'textedit', 'notes', 'pages'])
/** Browser address bars, identified by the browser's own control class / id (not page content). */
const ADDRESS_BAR = (ctx: ActionContext) =>
  isBrowser(ctx.process) && ctx.focusedInWeb === false &&
  (ctx.focusedClass === 'OmniboxViewViews' || ctx.focusedAutomationId === 'urlbar-input' || ctx.focusedClass === 'AXTextField')
const MODIFIER_ORDER = ['ctrl', 'control', 'cmd', 'command', 'alt', 'shift', 'win']

/** "Shift+Ctrl+L" → "ctrl+shift+l" so allowlist matching can't be dodged by ordering. */
export function normalizeKeys(keys: string): string {
  const parts = keys.toLowerCase().replace(/\s+/g, '').split('+').filter(Boolean).map((k) =>
    k === 'control' ? 'ctrl' : k === 'command' ? 'cmd' : k === 'return' ? 'enter' : k
  )
  const mods = parts.filter((p) => MODIFIER_ORDER.includes(p)).sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b))
  const rest = parts.filter((p) => !MODIFIER_ORDER.includes(p))
  return [...new Set(mods), ...rest].join('+')
}

const isEditor = (process?: string | null) => EDITORS.has((process ?? '').toLowerCase().replace(/\.exe$/, ''))

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** Everyday sites that open without asking. Matched on the exact host or a subdomain of it. */
export const TRUSTED_SITES = [
  'google.com', 'google.co.in', 'youtube.com', 'bing.com', 'duckduckgo.com', 'wikipedia.org',
  'x.com', 'twitter.com', 'instagram.com', 'facebook.com', 'linkedin.com', 'reddit.com', 'whatsapp.com',
  'github.com', 'microsoft.com', 'live.com', 'office.com', 'outlook.com',
  'amazon.in', 'amazon.com', 'flipkart.com', 'swiggy.com', 'zomato.com', 'irctc.co.in',
  'netflix.com', 'spotify.com', 'hotstar.com', 'jiocinema.com', 'ndtv.com', 'thehindu.com', 'bbc.com'
]

/** Well-known first-party subdomains (no user-hosted content) that may open freely. */
const TRUSTED_SUBDOMAINS = new Set([
  'mail.google.com', 'maps.google.com', 'news.google.com', 'calendar.google.com', 'translate.google.com',
  'music.youtube.com', 'web.whatsapp.com', 'outlook.live.com', 'outlook.office.com'
])
/** Redirectors and pages that forward visitors or their data elsewhere, even on trusted sites. */
const REDIRECT_PATH = /^\/(url|redirect|redir|out|away|l\.php|link|linkout|r|exit|safe_?browsing|amp|s)(\/|$)/i
/** A path segment that looks like a host name or URL (contains a dot, a colon or "%") can point elsewhere. */
const FOREIGN_SEGMENT = /[.:%@]/

/**
 * Opens without asking only when the link cannot carry data to a third party: https, default port,
 * no credentials, NO query string or fragment, a short path that is not a redirector, and the host is
 * a trusted site itself (or www./m.), a known first-party subdomain, or a Wikipedia language site.
 * User-content hosts (docs/sites/script.google.com, gist.github.com, forms…) are therefore excluded.
 */
export function isTrustedUrl(raw: string): boolean {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return false }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false
  if (u.search || u.hash || raw.includes('?') || raw.includes('#')) return false
  if (u.pathname.length > 80 || REDIRECT_PATH.test(u.pathname)) return false
  if (u.pathname.split('/').some((seg) => FOREIGN_SEGMENT.test(seg))) return false
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  if (TRUSTED_SUBDOMAINS.has(host) || /^[a-z]{2,3}(-[a-z]+)?\.(m\.)?wikipedia\.org$/.test(host)) return true
  return TRUSTED_SITES.some((d) => host === d || host === 'www.' + d || host === 'm.' + d)
}

export function classify(tool: string, input: Input, ctx: ActionContext = {}): ActionRisk {
  if (ctx.replaying && tool !== 'screen' && tool !== 'open_app') return 'consequential'
  const action = str(input.action).toLowerCase().trim()
  switch (tool) {
    case 'screen':
      return classifyScreen(action, input, ctx)
    case 'open_app':
      // Only plain app names. Anything path- or URI-like could run arbitrary programs.
      return /^[\p{L}\p{N} .&'+()-]{1,60}$/u.test(str(input.name)) && !/\.(exe|bat|cmd|ps1|vbs|lnk|msi|scr)$/i.test(str(input.name))
        ? 'reversible' : 'consequential'
    case 'open_url':
      // A link is a request to a server: an arbitrary host could receive data in its URL
      // (e.g. text the model read on screen). Plain searches and well-known sites open freely.
      return !str(input.url).trim() && str(input.search).trim() ? 'reversible'
        : isTrustedUrl(str(input.url)) ? 'reversible' : 'consequential'
    case 'ask_for_help':
      // Opens a draft to the contact the USER set in Settings; the AI cannot choose the recipient.
      return 'reversible'
    case 'set_reminder':
    case 'copy_to_clipboard':
      return 'reversible'
    case 'undo':
      // Undo is as risky as what it reverses (undoing a file change is a file change).
      return ctx.undoRisk === 'consequential' ? 'consequential' : 'reversible'
    case 'notifications':
      // Notification text is personal and app-controlled: sending it to the AI needs consent
      // each time unless the user allowed it.
      return ctx.allowNotificationContent ? 'safe' : 'consequential'
    case 'read_document':
      // A camera photo can show more than the page (people, other papers). Ask unless allowed.
      return ctx.allowCameraImages ? 'reversible' : 'consequential'
    case 'look_at_screen':
      // Sends a picture of the screen to a cloud model: ask each time unless the user allowed it.
      return ctx.allowScreenImages ? 'reversible' : 'consequential'
    case 'compose_email':
      // Opens a pre-filled draft only; pressing Send is itself gated by the verb rule.
      return 'reversible'
    case 'memory':
      // Saved memories are fed back into every future conversation, so a write could plant
      // instructions (e.g. from a web page). The user confirms the exact key and value.
      return ['recall', 'list'].includes(action) ? 'safe' : 'consequential'
    case 'files':
      return ['list', 'read'].includes(action) ? 'safe' : 'consequential'
    case 'planner':
      return ['list'].includes(action) ? 'safe' : action === 'delete' ? 'consequential' : 'reversible'
    case 'calendar':
      return ['upcoming', 'today', 'sync'].includes(action) ? 'safe' : 'consequential'
    case 'mail':
      if (action === 'send') return 'consequential'
      if (action === 'draft') return 'reversible'
      return ctx.allowNotificationContent ? 'safe' : 'consequential'
    default:
      return 'consequential' // unknown / future tools fail safe
  }
}

function classifyScreen(action: string, input: Input, ctx: ActionContext): ActionRisk {
  const sensitive = !!ctx.private || isSensitive(ctx.process, ctx.title)
  switch (action) {
    case 'read':
    case 'changes':
    case 'skipped':
    case 'actions':
    case 'windows':
      return 'safe'
    case 'back':
    case 'home':
      return 'reversible' // leaving is how you get OUT of a sensitive screen
    case 'focus':
      return 'reversible'
    case 'scroll':
      return sensitive ? 'consequential' : 'reversible'
    case 'key': {
      const keys = normalizeKeys(str(input.keys))
      if (sensitive || !ctx.process) return 'consequential'
      if (keys.split('+').includes('win')) return 'consequential'
      if (keys === 'enter' || keys === 'space') {
        // Enter/Space activate or submit. Benign only in editors or an address/search field,
        // and never in chats or shops.
        if (isMessaging(ctx.process, ctx.title) || isCommerce(ctx.process, ctx.title)) return 'consequential'
        if (isEditor(ctx.process) || ADDRESS_BAR(ctx)) return 'reversible'
        return 'consequential'
      }
      return REVERSIBLE_KEYS.has(keys) ? 'reversible' : 'consequential'
    }
    case 'click':
    case 'type': {
      if (!ctx.process) return 'consequential' // cannot verify what this touches
      if (sensitive) return 'consequential'
      const label = [ctx.targetLabel, str(input.target), action === 'click' ? str(input.text) : ''].join(' ')
      if (action === 'click' && ctx.ambiguous) return 'consequential'
      // A newline in typed text is an Enter press — it can send a message or submit a form.
      if (action === 'type' && /[\r\n]/.test(str(input.text)) && !isEditor(ctx.process)) return 'consequential'
      if (action === 'click' && CONSEQUENTIAL_VERBS.test(label)) return 'consequential'
      return 'reversible'
    }
    default:
      return 'consequential'
  }
}

export function authorize(
  tool: string,
  input: Input,
  autonomy: AutonomyLevel,
  preApproved: boolean,
  ctx: ActionContext = {}
): PolicyResult {
  const risk = classify(tool, input, ctx)
  if (risk === 'consequential') {
    return preApproved
      ? { risk, decision: 'allow', reason: 'You approved exactly this action.' }
      : { risk, decision: 'confirm', reason: reasonFor(tool, input, ctx) }
  }
  if (autonomy === 'guide' && risk !== 'safe') {
    return preApproved
      ? { risk, decision: 'allow', reason: 'You approved this action.' }
      : { risk, decision: 'confirm', reason: 'Guide mode only observes on its own; confirm to act.' }
  }
  return { risk, decision: 'allow', reason: risk === 'safe' ? 'Read-only.' : 'Reversible action within your autonomy level.' }
}

function reasonFor(tool: string, input: Input, ctx: ActionContext): string {
  if (tool === 'screen' && isSensitive(ctx.process, ctx.title))
    return `This is inside ${ctx.process} — terminals, system settings, banking and password apps always need your OK.`
  if (ctx.replaying && tool !== 'screen' && tool !== 'open_app') return 'During a replay only the clicks and typing you demonstrated run on their own; anything else needs your OK.'
  if (tool === 'files') return 'Changing, sharing or deleting files needs your OK.'
  if (tool === 'calendar') return 'Adding or modifying a calendar event needs your OK.'
  if (tool === 'mail' && str(input.action) === 'send') return 'Sending an email externally always needs your confirmation.'
  if (tool === 'mail') return 'Reading your emails and passing summaries to the AI needs your permission.'
  if (tool === 'planner') return 'Deleting a planner task needs your OK.'
  if (tool === 'open_url') return 'This opens a site that is not on the everyday list. Check the full address before you agree.'
  if (tool === 'memory') return 'Saved memories are used in every future conversation, so you confirm exactly what is kept.'
  if (tool === 'look_at_screen') return 'This sends a picture of the window to the AI service to describe it.'
  if (tool === 'read_document') return 'This takes a photo with your camera and sends it to the AI service to read.'
  if (tool === 'notifications') return 'This sends the text of your recent notifications to the AI service.'
  if (tool === 'screen' && str(input.action) === 'key') return 'This key press can send, delete or close something.'
  if (tool === 'screen') return 'This activates a control that can send, pay, delete or confirm something.'
  return 'This action can have effects outside your computer.'
}

/** Stable signature binding an approval to the exact tool + inputs. */
export function signature(tool: string, input: Input): string {
  const body = Object.keys(input)
    .filter((k) => !k.startsWith('__'))
    .sort()
    .map((k) => `${k}=${JSON.stringify(input[k])}`)
    .join(',')
  return `${tool}(${body})`
}
