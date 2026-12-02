/**
 * Architectural Cobalt-Blue & White geometric assistant emblem
 * inspired by minimalist negative-space silhouette grid art.
 */
export function Mark({ size = 20, onPrimary = false, className = '' }: { size?: number; onPrimary?: boolean; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="8"
        fill={onPrimary ? 'rgba(255,255,255,0.16)' : '#2563EB'}
      />
      <path
        d="M16.5 7.5C12.91 7.5 10 10.41 10 14C10 15.85 10.78 17.52 12.02 18.7L8.5 25H13.6L16 20.8L18.4 25H23.5L19.98 18.7C21.22 17.52 22 15.85 22 14C22 10.41 19.09 7.5 16.5 7.5Z"
        fill="#FFFFFF"
      />
      <circle cx="21.5" cy="13.5" r="1.35" fill={onPrimary ? '#FFFFFF' : '#93C5FD'} />
    </svg>
  )
}
