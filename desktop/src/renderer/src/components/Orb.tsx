import mark from '@/assets/mark.png'
import { cn } from '@/lib/utils'

export type OrbState = 'idle' | 'listening' | 'processing' | 'speaking' | 'awaiting' | 'error'

/**
 * Voice orb. LISTENING: ring follows the REAL mic amplitude. PROCESSING: constant-speed arc
 * (linear — constant motion). SPEAKING: slow breathing halo. AWAITING: amber ring.
 */
export function Orb({ state, amplitude, size = 56, onClick, label }: {
  state: OrbState; amplitude: number; size?: number; onClick: () => void; label: string
}) {
  const ring = state === 'listening' ? 1 + Math.min(1, amplitude) * 0.38 : 1
  const color = state === 'awaiting' ? 'var(--awaiting)' : state === 'error' ? 'var(--failed)' : 'var(--foreground)'
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="pressable relative grid shrink-0 cursor-default place-items-center rounded-full outline-none"
      style={{ width: size + 28, height: size + 28 }}>
      {state === 'listening' && (
        <>
          <span className="absolute rounded-full transition-transform duration-75"
            style={{ width: size + 10, height: size + 10, background: color, opacity: 0.08 + amplitude * 0.22, transform: `scale(${ring})` }} />
          <span className="absolute rounded-full border transition-transform duration-75"
            style={{ width: size + 8, height: size + 8, borderColor: color, opacity: 0.4 + amplitude * 0.5, transform: `scale(${ring})` }} />
        </>
      )}
      {state === 'processing' && (
        <span className="absolute rounded-full border-[1.5px] border-transparent"
          style={{ width: size + 14, height: size + 14, borderTopColor: color, animation: 'spin-linear 1.1s linear infinite' }} />
      )}
      {state === 'speaking' && (
        <span className="absolute animate-pulse rounded-full border"
          style={{ width: size + 12, height: size + 12, borderColor: color, opacity: 0.55 }} />
      )}
      {(state === 'awaiting' || state === 'error') && (
        <span className="absolute rounded-full border-2" style={{ width: size + 10, height: size + 10, borderColor: color }} />
      )}
      <span className={cn('relative grid place-items-center rounded-full bg-primary')} style={{ width: size, height: size }}>
        <img src={mark} alt="" draggable={false} className="dark:invert" style={{ height: size * 0.46 }} />
      </span>
    </button>
  )
}
