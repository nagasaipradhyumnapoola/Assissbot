import { cn } from '@/lib/utils'
export function StatusPill({ children, dot, className }: { children: React.ReactNode; dot?: string; className?: string }) {
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border border-border bg-raised px-2.5 text-[11.5px] font-medium text-muted', className)}>
      {dot && <span className="size-1.5 rounded-full" style={{ background: dot }} />}
      {children}
    </span>
  )
}
