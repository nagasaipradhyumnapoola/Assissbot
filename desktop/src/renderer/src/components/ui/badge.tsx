import { cn } from '@/lib/utils'

export function StatusPill({ children, dot, className }: { children: React.ReactNode; dot?: string; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1.5 rounded-[6px] border border-border bg-raised/70 px-2 text-[11px] font-medium text-muted', className)}>
      {dot && <span className="size-1.5 shrink-0 rounded-[2px]" style={{ background: dot }} />}
      {children}
    </span>
  )
}
