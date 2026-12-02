// Shared contracts between the Assissbot main process (agent runtime) and the UI.

// ── Perception ──────────────────────────────────────────────────────────────
export type Bounds = [left: number, top: number, right: number, bottom: number]

export type ElementRole =
  | 'button' | 'input' | 'text' | 'image' | 'checkbox' | 'list' | 'dialog' | 'progress'
  | 'link' | 'tab' | 'menu' | 'container'

export interface ScreenElement {
  /** Stable identity across observations (automation id or runtime id). */
  key: string
  /** UIA / AX runtime id — used to re-find exactly this element when acting. */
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
  /** Three-digit code the user says to approve by voice ("confirm 472"). */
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

export type LogSource = 'agent' | 'helper' | 'policy' | 'calendar' | 'mail' | 'reminder' | 'system'
export type LogLevel = 'info' | 'ok' | 'warn' | 'error'

export interface LiveLogEntry {
  id: string
  at: number
  source: LogSource
  level: LogLevel
  message: string
  detail?: string
}

// ── Personal Workspace: Planner, Calendar, Mail, Vault, Reminders ───────────
export type TaskStatus = 'todo' | 'in_progress' | 'done'

export interface ChecklistItem {
  text: string
  done: boolean
}

export interface PlannerTask {
  id: string
  title: string
  description: string
  status: TaskStatus
  dueAt?: number
  tags: string[]
  source: 'manual' | 'mail' | 'calendar' | 'agent'
  checklist: ChecklistItem[]
  reminderMinutes?: number
  createdAt: number
  updatedAt: number
}

export interface CalendarEvent {
  id: string
  title: string
  startAt: number
  endAt?: number
  location?: string
  meetingLink?: string
  description?: string
  source: 'google' | 'ics' | 'local'
  remindedLead?: boolean
  remindedStart?: boolean
}

export interface ExtractedMailTask {
  title: string
  dueAt?: number
}

export interface ExtractedMailMeeting {
  title: string
  startAt: number
  meetingLink?: string
}

export interface MailMessage {
  id: string
  from: string
  to?: string
  subject: string
  snippet: string
  body?: string
  date: number
  source: 'google' | 'imap'
  extractedTasks: ExtractedMailTask[]
  extractedMeetings: ExtractedMailMeeting[]
}

export interface VaultEntry {
  name: string
  relPath: string
  kind: 'folder' | 'file'
  ext: string
  size: number
  updatedAt: number
  source: 'Vault' | 'Agent' | 'Mail'
}

export interface ReminderItem {
  id: string
  text: string
  at: number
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
  handsFree: boolean
  readNotifications: boolean
  allowScreenImages: boolean
  allowCameraImages: boolean
  allowNotificationContent: boolean
  startAtLogin: boolean
  userName: string
  trustedName: string
  trustedEmail: string
  onboarded: boolean
  // Personal workspace & integrations
  dockPinned: boolean
  dockCompact: boolean
  reminderLeadMinutes: number
  calendarIcsUrl: string
  googleClientId: string
  googleConnected: boolean
  googleEmail: string
  imapHost: string
  imapPort: number
  smtpHost: string
  smtpPort: number
  mailAddress: string
}

/** Settings as the UI sees them: secrets only ever appear masked. */
export interface SettingsView extends Settings {
  freeLlmKeyMasked: string
  sarvamKeyMasked: string
  googleClientSecretMasked: string
  mailPasswordMasked: string
}

export type TestResult = { ok: true; detail: string } | { ok: false; reason: string }
