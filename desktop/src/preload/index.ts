import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AgentEvent, HistoryEntry, Settings, SettingsView, TestResult } from '../shared/types'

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
  setSecret: (name: 'freeLlmKey' | 'sarvamKey', value: string): Promise<SettingsView> => ipcRenderer.invoke('settings:setSecret', name, value),
  onSettingsChanged: (cb: (s: SettingsView) => void) => on('settings:changed', cb),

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

  transcribe: (pcm: ArrayBuffer, rate: number): Promise<{ ok: boolean; text?: string; language?: string; engine?: string; reason?: string }> =>
    ipcRenderer.invoke('voice:transcribe', pcm, rate),
  dictate: (): Promise<{ ok: boolean; text?: string; language?: string; engine?: string; reason?: string }> => ipcRenderer.invoke('voice:dictate'),
  speak: (text: string): Promise<Uint8Array | null> => ipcRenderer.invoke('voice:speak', text),
  onVoiceTrigger: (cb: (p?: { source?: string }) => void) => on('voice:trigger', cb),
  onVoiceStop: (cb: () => void) => on('voice:stop', cb),
  reportVoiceState: (state: string) => ipcRenderer.invoke('voice:state', state),
  onVoiceState: (cb: (s: string) => void) => on('voice:state', cb),
  onNarration: (cb: (n: { text: string; important: boolean; local?: boolean }) => void) => on('narration', cb),

  status: (): Promise<{ helper: boolean; platform: string; version: string; wake: boolean }> => ipcRenderer.invoke('app:status'),
  openMain: () => ipcRenderer.invoke('app:openMain'),
  hideCompanion: () => ipcRenderer.invoke('app:hideCompanion')
}

export type AssissbotApi = typeof api
contextBridge.exposeInMainWorld('assissbot', api)
