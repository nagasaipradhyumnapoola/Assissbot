import * as React from 'react'
import { cn } from '@/lib/utils'
export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-[18px] border border-border bg-card p-4', className)} {...p} />
}
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 px-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">{children}</div>
}
