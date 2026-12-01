import mark from '@/assets/mark.png'
/**
 * Flame mark. Default: tinted to the foreground (white on dark, black on light).
 * onPrimary: sits on a primary-coloured surface, so it takes the opposite tint.
 */
export function Mark({ size = 18, onPrimary = false, className = '' }: { size?: number; onPrimary?: boolean; className?: string }) {
  return <img src={mark} alt="" draggable={false} className={`${onPrimary ? 'dark:invert' : 'invert dark:invert-0'} ${className}`} style={{ height: size }} />
}
