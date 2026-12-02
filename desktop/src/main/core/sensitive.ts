// Single source of truth for app categories that change how Assissbot observes and acts on
// Windows. Shared by perception (what is captured) and the policy (what needs consent).

const BROWSERS = new Set(['chrome', 'msedge', 'brave', 'firefox', 'opera', 'vivaldi', 'arc', 'iexplore', 'thorium', 'safari', 'google chrome', 'microsoft edge', 'brave browser'])

/** Content is never captured or sent to an AI provider. */
const PRIVATE_PROCESSES = new Set([
  'keepass', 'keepassxc', '1password', 'bitwarden', 'dashlane', 'lastpass', 'enpass', 'roboform', 'nordpass',
  'credentialuibroker', 'consent', 'lsass', 'keychain access', 'passwords'
])
const PRIVATE_TITLES =
  /\b(net ?banking|internet banking|online banking|bank|upi|paytm|phonepe|google pay|gpay|razorpay|paypal|billdesk|ccavenue|payu|cred|wallet|demat|zerodha|groww|upstox|password manager|vault)\b/i

/** Any interaction beyond leaving needs explicit confirmation. */
const SYSTEM_PROCESSES = new Set([
  // Shells & terminals: typing here is arbitrary code execution.
  'cmd', 'powershell', 'pwsh', 'windowsterminal', 'wt', 'conhost', 'wsl', 'bash', 'mintty', 'alacritty', 'wezterm-gui',
  'openconsole', 'terminal', 'iterm2', 'iterm', 'warp', 'kitty',
  // System configuration & security.
  'systemsettings', 'system settings', 'system preferences', 'regedit', 'mmc', 'taskmgr', 'activity monitor', 'control', 'msconfig', 'secpol', 'gpedit', 'services', 'compmgmt',
  'devmgmt', 'sechealthui', 'msiexec', 'setup', 'installer', 'diskmgmt', 'disk utility', 'certmgr', 'userAccountControlSettings'
].map((s) => s.toLowerCase()))

const MESSAGING_PROCESSES = new Set([
  'whatsapp', 'whatsapp.root', 'telegram', 'ms-teams', 'teams', 'slack', 'discord', 'signal', 'outlook', 'olk',
  'thunderbird', 'skype', 'zoom', 'hxoutlook', 'mail', 'messages'
])
const MESSAGING_TITLES = /\b(whatsapp|gmail|inbox|outlook|messenger|telegram|slack|discord|teams|linkedin|instagram|twitter|x\.com|compose|new message)\b/i

const COMMERCE_TITLES =
  /\b(amazon|flipkart|myntra|swiggy|zomato|blinkit|zepto|bigbasket|uber|ola|irctc|makemytrip|goibibo|meesho|nykaa|ebay|aliexpress|booking\.com|airbnb|checkout|cart|place order|payment)\b/i

const norm = (p?: string | null) => (p ?? '').toLowerCase().replace(/\.exe$/, '')

export const isBrowser = (process?: string | null) => BROWSERS.has(norm(process))

export function isPrivate(process?: string | null, title?: string | null): boolean {
  const p = norm(process)
  if (PRIVATE_PROCESSES.has(p)) return true
  return isBrowser(p) && PRIVATE_TITLES.test(title ?? '')
}

export function isSensitive(process?: string | null, title?: string | null): boolean {
  return isPrivate(process, title) || SYSTEM_PROCESSES.has(norm(process))
}

export function isMessaging(process?: string | null, title?: string | null): boolean {
  const p = norm(process)
  return MESSAGING_PROCESSES.has(p) || (isBrowser(p) && MESSAGING_TITLES.test(title ?? ''))
}

export function isCommerce(process?: string | null, title?: string | null): boolean {
  return isBrowser(process) && COMMERCE_TITLES.test(title ?? '')
}

// ── Redaction ────────────────────────────────────────────────────────────────
const SECRET_CONTEXT =
  /(otp|one[- ]?time|passcode|pass code|\bpin\b|cvv|password|verif|security code|\bcode\b|auth|2fa|two[- ]factor|login|log in|sign[- ]?in|token|do not share|don't share)/i
const SECRET_NUMBER = /(?<![\d₹$.,])\d{4,8}(?![\d.,])/g
const MOSTLY_DIGITS = /^[\s\d-]{4,}$/
const LONG_SECRET = /\b(sk|pk|ghp|gho|xox[bp]|AIza|freellmapi)[-_][A-Za-z0-9_-]{12,}\b/g

export const hasSecretContext = (text: string) => SECRET_CONTEXT.test(text)

/**
 * Mask one-time codes, PINs and API-key-like strings so they never reach memory, logs or a
 * provider. Amounts (₹1,299) are kept. `force` = the window as a whole mentions codes.
 */
export function redact(text: string, opts: { input?: boolean; force?: boolean } = {}): string {
  if (!text) return text
  let t = text.replace(LONG_SECRET, '••••')
  if (opts.input && MOSTLY_DIGITS.test(t)) return '•••• (hidden)'
  if (!opts.force && !SECRET_CONTEXT.test(t)) return t
  t = t.replace(SECRET_NUMBER, '••••')
  return t
}
