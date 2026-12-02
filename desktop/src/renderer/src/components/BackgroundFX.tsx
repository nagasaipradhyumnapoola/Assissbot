/**
 * Subtle cobalt-blue ambient backdrop:
 * soft radial dot matrix + drifting cobalt spotlight on pure black ground.
 * Automatically disabled in High Contrast and reduced-motion environments.
 */
export function BackgroundFX() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <div className="bg-dot-matrix absolute inset-0 opacity-75" />
      <div
        className="animate-beam absolute -top-36 left-1/2 h-[380px] w-[560px] -translate-x-1/2 rounded-[50%] blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--sheen) 0%, transparent 68%)' }}
      />
    </div>
  )
}
