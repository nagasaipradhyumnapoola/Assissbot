// Shared contracts between the Assissbot main process (agent runtime) and the UI.

// ── Perception ──────────────────────────────────────────────────────────────
export type Bounds = [left: number, top: number, right: number, bottom: number]

export type ElementRole =
  | 'button' | 'input' | 'text' | 'image' | 'checkbox' | 'list' | 'dialog' | 'progress'
  | 'link' | 'tab' | 'menu' | 'container'

export interface ScreenElement {
  /** Stable identity across observations (automation id or runtime id). */
  key: string
  /** UIA runtime id — used to re-find exactly this element when acting. */
  runtimeId: string
  /** Native control class / automation id (set by the app's own code, not by page content). */
  className?: string
  automationId?: string
  /** Focused element is inside web page content (page-controlled). */
  inWeb?: boolean
  role: ElementRole
  label: string
  value: string
  bounds: Bounds
  enabled: boolean
  focused: boolean
  invokable: boolean
  editable: boolean
  scrollable: boolean
  checked: boolean
  selected: boolean
}

export interface ScreenObservation {
  version: number
  hwnd: number
  process: string
  title: string
  timestamp: number
  elements: ScreenElement[]
  /** True when the app is private (banking, password manager): no content captured. */
  private: boolean
}

export type ChangeKind =
  | 'window' | 'dialog' | 'error' | 'price' | 'value' | 'loading' | 'state' | 'added' | 'removed'
export type Importance = 'high' | 'medium' | 'low'

export interface Change {
  kind: ChangeKind
  importance: Importance
  description: string
  key?: string
}

export interface ScreenDelta {
  fromVersion: number
  toVersion: number
  process: string
  changes: Change[]
}

// ── Execution / authorization ───────────────────────────────────────────────
export type AutonomyLevel = 'guide' | 'assist' | 'delegate'
export type ActionRisk = 'safe' | 'reversible' | 'consequential'
export type Decision = 'allow' | 'confirm' | 'deny'

export interface PendingAuthorization {
  id: string
  tool: string
  headline: string
  details: string
  reason: string
  signature: string
  /** Two-digit code the user says to approve by voice ("confirm 47"). */
  code: string
}

// ── Agent runtime events (main → UI) ────────────────────────────────────────
export type AgentPhase = 'idle' | 'understanding' | 'executing' | 'awaiting' | 'failed'

export type AgentEvent =
  | { type: 'phase'; phase: AgentPhase; step?: string }
  | { type: 'tool'; tool: string; label: string; status: 'running' | 'verified' | 'unconfirmed' | 'failed' | 'blocked' | 'awaiting'; detail?: string }
  | { type: 'authorization'; pending: PendingAuthorization }
  | { type: 'reply'; text: string; language?: string }
  | { type: 'error'; message: string }
  | { type: 'stopped' }

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'step'
  text: string
  status?: 'running' | 'verified' | 'unconfirmed' | 'failed' | 'blocked' | 'awaiting'
  at: number
}

// ── Activity log ("records everything it does") ─────────────────────────────
export interface HistoryEntry {
  id: string
  at: number
  kind: 'request' | 'action' | 'blocked' | 'confirmation' | 'reply' | 'error'
  summary: string
  tool?: string
  risk?: ActionRisk
  outcome?: 'verified' | 'failed' | 'awaiting' | 'denied' | 'approved' | 'blocked' | 'unknown'
  evidence?: string
  app?: string
}

// ── Settings ────────────────────────────────────────────────────────────────
export type ProviderId = 'freellm' | 'sarvam'

export interface Settings {
  provider: ProviderId
  freeLlmBaseUrl: string
  freeLlmModel: string
  sarvamModel: string
  voiceEngine: 'auto' | 'sarvam' | 'system'
  voiceLanguage: string
  speechRate: number
  speakReplies: boolean
  autonomy: AutonomyLevel
  mode: 'normal' | 'accessibility'
  narration: 'essential' | 'balanced' | 'detailed' | 'complete'
  theme: 'dark' | 'light' | 'contrast'
  hotkey: string
  /** Always-on, on-device wake word ("Hey Assissbot") + voice stop + automatic follow-up listening. */
  handsFree: boolean
  /** Speak incoming notifications (Accessibility mode). */
  readNotifications: boolean
  /** Send window pictures for description without asking each time. */
  allowScreenImages: boolean
  /** Send camera photos of documents to the AI without asking (a spoken "read this" always counts as asking). */
  allowCameraImages: boolean
  /** Let the AI read notification text without asking each time. */
  allowNotificationContent: boolean
  /** Launch at Windows sign-in (hidden, listening) so it is always available. */
  startAtLogin: boolean
  userName: string
  /** Trusted person for "get help": only ever set by the user in Settings, never by the AI. */
  trustedName: string
  trustedEmail: string
  onboarded: boolean
}

/** Settings as the UI sees them: secrets only ever appear masked. */
export interface SettingsView extends Settings {
  freeLlmKeyMasked: string
  sarvamKeyMasked: string
}

export type TestResult = { ok: true; detail: string } | { ok: false; reason: string }
