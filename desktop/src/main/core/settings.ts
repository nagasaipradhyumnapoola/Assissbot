// Settings + secrets. Secrets (provider keys) are encrypted with Electron safeStorage, which
// uses Windows DPAPI bound to the signed-in user — the desktop equivalent of Android Keystore.
// They are never logged, never placed in prompts, and only ever shown masked in the UI.
import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Settings, SettingsView } from '@shared/types'

type SecretName = 'freeLlmKey' | 'sarvamKey'

const DEFAULTS: Settings = {
  provider: 'freellm',
  freeLlmBaseUrl: 'http://127.0.0.1:31415/v1',
  freeLlmModel: 'smart',
  sarvamModel: 'sarvam-105b',
  voiceEngine: 'auto',
  voiceLanguage: 'auto',
  speechRate: 1,
  speakReplies: true,
  autonomy: 'assist',
  mode: 'normal',
  narration: 'balanced',
  theme: 'dark',
  hotkey: 'Control+Shift+Space',
  handsFree: true,
  readNotifications: true,
  allowScreenImages: false,
  allowCameraImages: false,
  allowNotificationContent: false,
  startAtLogin: true,
  userName: '',
  trustedName: '',
  trustedEmail: '',
  onboarded: false
}

const dir = () => {
  const d = app.getPath('userData')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}
const settingsFile = () => join(dir(), 'settings.json')
const secretsFile = () => join(dir(), 'secrets.json')

let cache: Settings | null = null
let secretCache: Partial<Record<SecretName, string>> | null = null

export function getSettings(): Settings {
  if (cache) return cache
  try {
    cache = { ...DEFAULTS, ...JSON.parse(readFileSync(settingsFile(), 'utf8')) }
    // 'auto' (the gateway's own router) is now the last link of the smart chain.
    if (cache!.freeLlmModel === 'auto') cache!.freeLlmModel = 'smart'
  } catch {
    cache = { ...DEFAULTS }
  }
  return cache!
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  if (typeof next.speechRate === 'number') next.speechRate = Math.min(2, Math.max(0.5, next.speechRate))
  cache = next
  writeFileSync(settingsFile(), JSON.stringify(next, null, 2))
  return next
}

function loadSecrets(): Partial<Record<SecretName, string>> {
  if (secretCache) return secretCache
  const out: Partial<Record<SecretName, string>> = {}
  try {
    const raw = JSON.parse(readFileSync(secretsFile(), 'utf8')) as Record<string, string>
    for (const [k, v] of Object.entries(raw)) {
      try {
        out[k as SecretName] = safeStorage.decryptString(Buffer.from(v, 'base64'))
      } catch { /* unreadable (different user/machine) → treat as unset */ }
    }
  } catch { /* no secrets yet */ }
  secretCache = out
  return out
}

export function getSecret(name: SecretName): string {
  return loadSecrets()[name] ?? ''
}

export function setSecret(name: SecretName, value: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable; the key was not saved.')
  const secrets = { ...loadSecrets(), [name]: value.trim() }
  secretCache = secrets
  const enc: Record<string, string> = {}
  for (const [k, v] of Object.entries(secrets)) if (v) enc[k] = safeStorage.encryptString(v).toString('base64')
  writeFileSync(secretsFile(), JSON.stringify(enc, null, 2))
}

export function mask(secret: string): string {
  if (!secret) return ''
  if (secret.length <= 8) return '••••'
  return `${secret.slice(0, 4)}••••••${secret.slice(-4)}`
}

export function settingsView(): SettingsView {
  return { ...getSettings(), freeLlmKeyMasked: mask(getSecret('freeLlmKey')), sarvamKeyMasked: mask(getSecret('sarvamKey')) }
}

/**
 * Development only: seed keys from a gitignored `.dev-secrets.json` next to package.json so the
 * live providers can be exercised without typing keys. Never runs in a packaged build.
 */
export function seedDevSecrets(projectRoot: string): void {
  if (app.isPackaged) return
  const f = join(projectRoot, '.dev-secrets.json')
  if (!existsSync(f)) return
  try {
    const s = JSON.parse(readFileSync(f, 'utf8')) as { freeLlmKey?: string; sarvamKey?: string; freeLlmBaseUrl?: string }
    if (s.freeLlmKey && !getSecret('freeLlmKey')) setSecret('freeLlmKey', s.freeLlmKey)
    if (s.sarvamKey && !getSecret('sarvamKey')) setSecret('sarvamKey', s.sarvamKey)
    if (s.freeLlmBaseUrl && getSettings().freeLlmBaseUrl === DEFAULTS.freeLlmBaseUrl) updateSettings({ freeLlmBaseUrl: s.freeLlmBaseUrl })
  } catch { /* ignore malformed dev file */ }
}
