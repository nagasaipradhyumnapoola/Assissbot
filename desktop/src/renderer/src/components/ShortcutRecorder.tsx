import { useEffect, useState } from 'react'
import { Keyboard, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const MOD_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta'])

function formatKey(e: KeyboardEvent): string | null {
  if (MOD_KEYS.has(e.key)) return null
  const mods: string[] = []
  if (e.ctrlKey) mods.push('Control')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  if (e.metaKey) mods.push('Super')

  let k = e.key
  if (k === ' ') k = 'Space'
  else if (k === 'ArrowUp') k = 'Up'
  else if (k === 'ArrowDown') k = 'Down'
  else if (k === 'ArrowLeft') k = 'Left'
  else if (k === 'ArrowRight') k = 'Right'
  else if (k.length === 1) k = k.toUpperCase()
  else if (!/^F([1-9]|1[0-2])$/.test(k) && !['Enter', 'Tab', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Insert'].includes(k)) {
    return null
  }

  // Require at least one modifier unless it's a Function key (F1..F12)
  if (mods.length === 0 && !/^F([1-9]|1[0-2])$/.test(k)) return null
  return [...mods, k].join('+')
}

export function formatShortcutKeys(accelerator: string): string[] {
  if (!accelerator.trim()) return []
  return accelerator.replace(/CommandOrControl/g, 'Ctrl/Cmd').replace(/Control/g, 'Ctrl').split('+').filter(Boolean)
}

/**
 * Interactive key-capture shortcut recorder so users choose their own global shortcut.
 * Fully keyboard- and screen-reader-accessible.
 */
export function ShortcutRecorder({
  value,
  onSave
}: {
  value: string
  onSave: (nextHotkey: string) => Promise<void>
}) {
  const [recording, setRecording] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; hotkey: string; error?: string } | null>(null)

  useEffect(() => {
    void window.assissbot.hotkeyStatus().then(setStatus)
  }, [value])

  useEffect(() => {
    if (!recording) return
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecording(false)
        return
      }
      const accel = formatKey(e)
      if (!accel) return
      setRecording(false)
      void onSave(accel).then(async () => {
        setStatus(await window.assissbot.hotkeyStatus())
      })
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recording, onSave])

  const keys = formatShortcutKeys(value)

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setRecording((r) => !r)}
          aria-pressed={recording}
          aria-label={recording ? 'Press your custom shortcut keys now, or press Escape to cancel' : `Record custom shortcut. Current shortcut: ${keys.join(' plus ') || 'None'}`}
          className={cn(
            'pressable flex h-10 min-w-[210px] flex-1 cursor-pointer items-center justify-between gap-3 rounded-[11px] px-3.5 text-[13px] transition-all',
            recording
              ? 'ring-2 ring-primary bg-primary/15 text-white'
              : 'bg-raised text-foreground hover:bg-[#192338]'
          )}
        >
          <span className="flex items-center gap-2">
            <Keyboard className={cn('size-4', recording ? 'text-primary' : 'text-muted')} aria-hidden />
            <span>{recording ? 'Press shortcut keys… (Esc to cancel)' : keys.length ? 'Custom shortcut' : 'Click to record shortcut'}</span>
          </span>
          {!recording && keys.length > 0 && (
            <span className="flex items-center gap-1">
              {keys.map((k) => (
                <kbd key={k} className="rounded-[6px] bg-primary px-2 py-0.5 font-sans text-[11px] font-semibold text-white">{k}</kbd>
              ))}
            </span>
          )}
        </button>

        {value && (
          <Button variant="ghost" size="sm" onClick={() => void onSave('')} aria-label="Clear shortcut">
            <X className="size-3.5" />Clear
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void onSave('Alt+Shift+A')}
          aria-label="Use Alt+Shift+A shortcut"
        >
          <RotateCcw className="size-3.5" />Alt+Shift+A
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11.5px]" aria-live="polite">
        <span className={cn('size-1.5 rounded-[2px]', status?.ok ? 'bg-verified' : value ? 'bg-awaiting' : 'bg-faint')} aria-hidden />
        <span className={cn(status?.error ? 'text-awaiting' : 'text-faint')}>
          {status?.error
            ? status.error
            : status?.ok
              ? `Active globally (${value}) — press anytime to talk or stop.`
              : 'Click above and press any key combo (e.g. Ctrl+Alt+A, Alt+Shift+B, F8).'}
        </span>
      </div>
    </div>
  )
}
