import { LoaderCircle } from 'lucide-react'
import mark from '@/assets/mark.png'
import { cn } from '@/lib/utils'

export type OrbState = 'idle' | 'listening' | 'processing' | 'speaking' | 'awaiting' | 'error'

/**
 * Compact voice control tile sitting flush inside the composer bar.
 * LISTENING: live 3-bar audio meter driven by real mic amplitude.
 * PROCESSING: crisp spinning indicator. SPEAKING: subtle pulsing bars.
 * AWAITING / ERROR: amber or red state border.
 */
export function Orb({ state, amplitude, size = 38, onClick, label }: {
  state: OrbState; amplitude: number; size?: number; onClick: () => void; label: string
}) {
  const amp = Math.min(1, Math.max(0, amplitude))
  const toneBorder =
    state === 'awaiting' ? 'border-awaiting text-awaiting bg-awaiting/10'
      : state === 'error' ? 'border-failed text-failed bg-failed/10'
        : state === 'listening' ? 'border-foreground bg-primary text-primary-foreground shadow-[0_0_16px_var(--sheen)]'
          : state === 'processing' || state === 'speaking' ? 'border-foreground/60 bg-raised text-foreground'
            : 'border-transparent bg-primary text-primary-foreground hover:opacity-90'

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{ width: size, height: size }}
      className={cn(
        'pressable relative grid shrink-0 cursor-default place-items-center overflow-hidden rounded-[10px] border outline-none',
        toneBorder
      )}
    >
      {state === 'listening' ? (
        <span className="flex items-center gap-[3px]" aria-hidden>
          <span className="w-[2.5px] rounded-[1px] bg-primary-foreground transition-all duration-75" style={{ height: 7 + amp * 10 }} />
          <span className="w-[2.5px] rounded-[1px] bg-primary-foreground transition-all duration-75" style={{ height: 11 + amp * 12 }} />
          <span className="w-[2.5px] rounded-[1px] bg-primary-foreground transition-all duration-75" style={{ height: 7 + amp * 10 }} />
        </span>
      ) : state === 'processing' ? (
        <LoaderCircle className="size-4 animate-spin text-foreground" aria-hidden />
      ) : state === 'speaking' ? (
        <span className="pulse-bar flex items-center gap-[3px]" aria-hidden>
          <span className="h-2.5 w-[2.5px] rounded-[1px] bg-foreground" />
          <span className="h-4 w-[2.5px] rounded-[1px] bg-foreground" />
          <span className="h-2.5 w-[2.5px] rounded-[1px] bg-foreground" />
        </span>
      ) : (
        <img
          src={mark}
          alt=""
          draggable={false}
          className={cn(state === 'idle' ? 'dark:invert' : 'invert dark:invert-0')}
          style={{ height: size * 0.44 }}
        />
      )}
    </button>
  )
}
