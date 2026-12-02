import * as SwitchPrimitive from '@radix-ui/react-switch'
import { cn } from '@/lib/utils'

export function Switch({ className, ...p }: SwitchPrimitive.SwitchProps) {
  return (
    <SwitchPrimitive.Root className={cn('peer inline-flex h-[22px] w-[38px] shrink-0 cursor-default items-center rounded-[7px] border border-border bg-raised transition-colors data-[state=checked]:bg-primary data-[state=checked]:border-primary', className)} {...p}>
      <SwitchPrimitive.Thumb className="pointer-events-none block size-4 translate-x-[2px] rounded-[4px] bg-foreground transition-transform duration-200 [transition-timing-function:var(--ease-out)] data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-primary-foreground" />
    </SwitchPrimitive.Root>
  )
}
