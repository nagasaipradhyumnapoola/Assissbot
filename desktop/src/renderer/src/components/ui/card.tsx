import * as React from 'react'
import { cn } from '@/lib/utils'

/** Borderless tonal surface card — uses subtle depth over black instead of noisy hairlines. */
export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('surface-highlight rounded-[16px] bg-card p-4', className)} {...p} />
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mb-2.5 px-0.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint', className)}>{children}</div>
}
