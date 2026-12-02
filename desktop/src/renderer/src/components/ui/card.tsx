import * as React from 'react'
import { cn } from '@/lib/utils'

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('surface-highlight rounded-[14px] border border-border/70 bg-card/85 p-4 backdrop-blur-sm', className)} {...p} />
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mb-2 px-0.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint', className)}>{children}</div>
}
