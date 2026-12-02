import * as Tabs from '@radix-ui/react-tabs'
import { cn } from '@/lib/utils'

export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T; onChange: (v: T) => void; options: [T, string][]; className?: string
}) {
  return (
    <Tabs.Root value={value} onValueChange={(v) => onChange(v as T)}>
      <Tabs.List className={cn('flex gap-1 rounded-[12px] bg-card p-1', className)}>
        {options.map(([id, label]) => (
          <Tabs.Trigger
            key={id}
            value={id}
            className="h-8 flex-1 cursor-pointer rounded-[9px] px-2.5 text-[12px] font-medium text-muted transition-colors data-[state=active]:bg-primary data-[state=active]:text-white hover:text-foreground"
          >
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs.Root>
  )
}
