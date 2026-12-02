import { LoaderCircle } from 'lucide-react'
import { Mark } from '@/components/Mark'
import { cn } from '@/lib/utils'

export type OrbState = 'idle' | 'listening' | 'processing' | 'speaking' | 'awaiting' | 'error'

/**
 * Compact cobalt-blue voice control tile sitting flush inside the composer bar.
 */
export function Orb({ state, amplitude, size = 38, onClick, label }: {
  state: OrbState; amplitude: number; size?: number; onClick: () => void; label: string
}) {
  const amp = Math.min(1, Math.max(0, amplitude))
  const tone =
    state === 'awaiting' ? 'ring-2 ring-awaiting bg-awaiting/15 text-awaiting'
      : state === 'error' ? 'ring-2 ring-failed bg-failed/15 text-failed'
        : state === 'listening' ? 'btn-shimmer bg-primary text-white shadow-[0_0_22px_rgba(37,99,235,0.55)]'
          : state === 'processing' || state === 'speaking' ? 'bg-raised text-foreground'
            : 'btn-shimmer bg-primary text-white hover:bg-accent'

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{ width: size, height: size }}
      className={cn(
        'pressable relative grid shrink-0 cursor-pointer place-items-center overflow-hidden rounded-[11px] outline-none',
        tone
      )}
    >
      {state === 'listening' ? (
        <span className="flex items-center gap-[3px]" aria-hidden>
          <span className="w-[2.5px] rounded-[1px] bg-white transition-all duration-75" style={{ height: 7 + amp * 10 }} />
          <span className="w-[2.5px] rounded-[1px] bg-white transition-all duration-75" style={{ height: 11 + amp * 12 }} />
          <span className="w-[2.5px] rounded-[1px] bg-white transition-all duration-75" style={{ height: 7 + amp * 10 }} />
        </span>
      ) : state === 'processing' ? (
        <LoaderCircle className="size-4 animate-spin text-foreground" aria-hidden />
      ) : state === 'speaking' ? (
        <span className="pulse-bar flex items-center gap-[3px]" aria-hidden>
          <span className="h-2.5 w-[2.5px] rounded-[1px] bg-primary" />
          <span className="h-4 w-[2.5px] rounded-[1px] bg-primary" />
          <span className="h-2.5 w-[2.5px] rounded-[1px] bg-primary" />
        </span>
      ) : (
        <Mark size={Math.round(size * 0.6)} onPrimary={state === 'idle'} />
      )}
    </button>
  )
}
