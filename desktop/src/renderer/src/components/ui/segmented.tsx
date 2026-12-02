import * as Tabs from '@radix-ui/react-tabs'
import { cn } from '@/lib/utils'

export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T; onChange: (v: T) => void; options: [T, string][]; className?: string
}) {
  return (
    <Tabs.Root value={value} onValueChange={(v) => onChange(v as T)}>
      <Tabs.List className={cn('flex gap-0.5 rounded-[10px] border border-border bg-background p-1', className)}>
        {options.map(([id, label]) => (
          <Tabs.Trigger key={id} value={id}
            className="h-7 flex-1 cursor-default rounded-[7px] text-[12px] font-medium text-faint transition-colors data-[state=active]:bg-raised data-[state=active]:text-foreground data-[state=active]:shadow-[inset_0_1px_0_var(--highlight)] hover:text-foreground">
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs.Root>
  )
}
