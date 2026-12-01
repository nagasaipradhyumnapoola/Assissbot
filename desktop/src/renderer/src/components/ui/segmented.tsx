import * as Tabs from '@radix-ui/react-tabs'
import { cn } from '@/lib/utils'
export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T; onChange: (v: T) => void; options: [T, string][]; className?: string
}) {
  return (
    <Tabs.Root value={value} onValueChange={(v) => onChange(v as T)}>
      <Tabs.List className={cn('flex rounded-[12px] border border-border bg-background p-[3px]', className)}>
        {options.map(([id, label]) => (
          <Tabs.Trigger key={id} value={id}
            className="h-8 flex-1 rounded-[9px] text-[12.5px] font-medium text-faint transition-colors data-[state=active]:bg-raised data-[state=active]:text-foreground hover:text-foreground">
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs.Root>
  )
}
