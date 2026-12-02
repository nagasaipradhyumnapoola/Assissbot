/**
 * Subtle 21st.dev-style monochrome ambient background:
 * radial dot matrix + slow drifting neutral spotlight (automatically off in High Contrast / reduced motion).
 */
export function BackgroundFX() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <div className="bg-dot-matrix absolute inset-0" />
      <div
        className="animate-beam absolute -top-28 left-1/2 h-[340px] w-[520px] -translate-x-1/2 rounded-[50%] blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--sheen) 0%, transparent 70%)' }}
      />
    </div>
  )
}
