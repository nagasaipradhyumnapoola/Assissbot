import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AgentEvent,
  CalendarEvent,
  HistoryEntry,
  LiveLogEntry,
  MailMessage,
  PlannerTask,
  ReminderItem,
  Settings,
  SettingsView,
  TestResult,
  VaultEntry
} from '../shared/types'

function on<T>(channel: string, cb: (payload: T) => void) {
  const handler = (_e: IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => { ipcRenderer.removeListener(channel, handler) }
}

const api = {
  send: (text: string) => ipcRenderer.invoke('agent:send', text),
  approve: (signature: string) => ipcRenderer.invoke('agent:approve', signature),
  deny: () => ipcRenderer.invoke('agent:deny'),
  stop: () => ipcRenderer.invoke('agent:stop'),
  reset: () => ipcRenderer.invoke('agent:reset'),
  onEvent: (cb: (e: AgentEvent) => void) => on('agent:event', cb),

  getSettings: (): Promise<SettingsView> => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<Settings>): Promise<SettingsView> => ipcRenderer.invoke('settings:update', patch),
  setSecret: (name: 'freeLlmKey' | 'sarvamKey' | 'googleClientSecret' | 'mailPassword', value: string): Promise<SettingsView> =>
    ipcRenderer.invoke('settings:setSecret', name, value),
  onSettingsChanged: (cb: (s: SettingsView) => void) => on('settings:changed', cb),

  setCompact: (compact: boolean): Promise<SettingsView> => ipcRenderer.invoke('window:setCompact', compact),
  setPinned: (pinned: boolean): Promise<SettingsView> => ipcRenderer.invoke('window:setPinned', pinned),
  dockRight: (): Promise<boolean> => ipcRenderer.invoke('window:dockRight'),

  testProvider: (p: 'freellm' | 'sarvam'): Promise<TestResult> => ipcRenderer.invoke('provider:test', p),
  listModels: (): Promise<string[]> => ipcRenderer.invoke('provider:models'),

  activity: (): Promise<HistoryEntry[]> => ipcRenderer.invoke('activity:list'),
  memories: (): Promise<{ key: string; value: string; at: number }[]> => ipcRenderer.invoke('memory:list'),
  forgetMemory: (key: string) => ipcRenderer.invoke('memory:forget', key),
  exportMemory: (): Promise<string> => ipcRenderer.invoke('memory:export'),
  workflows: (): Promise<{ id: string; name: string; createdAt: number; steps: string[]; asks: number[] }[]> => ipcRenderer.invoke('workflows:list'),
  deleteWorkflow: (id: string) => ipcRenderer.invoke('workflows:delete', id),
  unfinishedTask: (): Promise<{ goal: string; steps: number; state: 'running' | 'paused'; updatedAt: number } | null> => ipcRenderer.invoke('task:get'),
  onCameraCapture: (cb: (id: string) => void) => {
    const h = (_e: unknown, id: string) => cb(id)
    ipcRenderer.on('camera:capture', h)
    return () => { ipcRenderer.removeListener('camera:capture', h) }
  },
  sendCameraFrame: (id: string, dataUrl: string | null, error?: string) => ipcRenderer.invoke('camera:frame', id, dataUrl, error),
  clearActivity: () => ipcRenderer.invoke('activity:clear'),
  onActivity: (cb: (e: HistoryEntry) => void) => on('activity:entry', cb),

  // Live logs
  logs: (): Promise<LiveLogEntry[]> => ipcRenderer.invoke('logs:list'),
  clearLogs: (): Promise<boolean> => ipcRenderer.invoke('logs:clear'),
  onLog: (cb: (entry: LiveLogEntry) => void) => on('logs:entry', cb),

  // Planner & Reminders
  plannerList: (): Promise<PlannerTask[]> => ipcRenderer.invoke('planner:list'),
  plannerAdd: (input: { title: string; description?: string; status?: PlannerTask['status']; dueAt?: number; tags?: string[] }): Promise<PlannerTask> =>
    ipcRenderer.invoke('planner:add', input),
  plannerUpdate: (id: string, patch: Partial<PlannerTask>): Promise<PlannerTask | null> => ipcRenderer.invoke('planner:update', id, patch),
  plannerDelete: (id: string): Promise<boolean> => ipcRenderer.invoke('planner:delete', id),
  remindersList: (): Promise<ReminderItem[]> => ipcRenderer.invoke('reminders:list'),
  remindersAdd: (text: string, at: number): Promise<ReminderItem> => ipcRenderer.invoke('reminders:add', text, at),
  remindersCancel: (id: string): Promise<boolean> => ipcRenderer.invoke('reminders:cancel', id),
  onReminderFired: (cb: (r: ReminderItem) => void) => on('reminder:fired', cb),

  // Calendar & Google
  calendarList: (): Promise<CalendarEvent[]> => ipcRenderer.invoke('calendar:list'),
  calendarAdd: (input: { title: string; startAt: number; endAt?: number; location?: string; meetingLink?: string; description?: string }): Promise<CalendarEvent> =>
    ipcRenderer.invoke('calendar:addLocal', input),
  calendarDelete: (id: string): Promise<boolean> => ipcRenderer.invoke('calendar:delete', id),
  calendarSync: (): Promise<CalendarEvent[]> => ipcRenderer.invoke('calendar:sync'),
  onCalendarAlert: (cb: (p: { event: CalendarEvent; kind: 'lead' | 'start' }) => void) => on('calendar:alert', cb),
  googleConnect: (): Promise<{ ok: boolean; email?: string; error?: string }> => ipcRenderer.invoke('google:connect'),
  googleDisconnect: (): Promise<SettingsView> => ipcRenderer.invoke('google:disconnect'),

  // Mail
  mailList: (): Promise<MailMessage[]> => ipcRenderer.invoke('mail:list'),
  mailSync: (): Promise<MailMessage[]> => ipcRenderer.invoke('mail:sync'),
  mailSend: (to: string, subject: string, body: string): Promise<boolean> => ipcRenderer.invoke('mail:send', to, subject, body),
  mailAddExtracted: (kind: 'task' | 'meeting', payload: { title: string; at?: number; meetingLink?: string }) =>
    ipcRenderer.invoke('mail:addExtracted', kind, payload),

  // Personal Vault
  vaultRoot: (): Promise<string> => ipcRenderer.invoke('vault:root'),
  vaultList: (relDir = ''): Promise<VaultEntry[]> => ipcRenderer.invoke('vault:list', relDir),
  vaultCreateFolder: (relPath: string): Promise<boolean> => ipcRenderer.invoke('vault:createFolder', relPath),
  vaultRead: (relPath: string): Promise<string | null> => ipcRenderer.invoke('vault:read', relPath),
  vaultWrite: (relPath: string, content: string): Promise<boolean> => ipcRenderer.invoke('vault:write', relPath, content),
  vaultDelete: (relPath: string): Promise<boolean> => ipcRenderer.invoke('vault:delete', relPath),

  transcribe: (pcm: ArrayBuffer, rate: number): Promise<{ ok: boolean; text?: string; language?: string; engine?: string; reason?: string }> =>
    ipcRenderer.invoke('voice:transcribe', pcm, rate),
  dictate: (): Promise<{ ok: boolean; text?: string; language?: string; engine?: string; reason?: string }> => ipcRenderer.invoke('voice:dictate'),
  speak: (text: string): Promise<Uint8Array | null> => ipcRenderer.invoke('voice:speak', text),
  speakNative: (text: string): Promise<boolean> => ipcRenderer.invoke('voice:speakNative', text),
  stopNative: (): Promise<boolean> => ipcRenderer.invoke('voice:stopNative'),
  onVoiceTrigger: (cb: (p?: { source?: string }) => void) => on('voice:trigger', cb),
  onVoiceStop: (cb: () => void) => on('voice:stop', cb),
  reportVoiceState: (state: string) => ipcRenderer.invoke('voice:state', state),
  onVoiceState: (cb: (s: string) => void) => on('voice:state', cb),
  onNarration: (cb: (n: { text: string; important: boolean; local?: boolean; handledNatively?: boolean }) => void) => on('narration', cb),

  hotkeyStatus: (): Promise<{ ok: boolean; hotkey: string; error?: string }> => ipcRenderer.invoke('hotkey:status'),
  status: (): Promise<{ helper: boolean; platform: string; version: string; wake: boolean }> => ipcRenderer.invoke('app:status'),
  openMain: () => ipcRenderer.invoke('app:openMain'),
  hideCompanion: () => ipcRenderer.invoke('app:hideCompanion')
}

export type AssissbotApi = typeof api
contextBridge.exposeInMainWorld('assissbot', api)
