import * as SwitchPrimitive from '@radix-ui/react-switch'
import { cn } from '@/lib/utils'

export function Switch({ className, ...p }: SwitchPrimitive.SwitchProps) {
  return (
    <SwitchPrimitive.Root className={cn('peer inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-[8px] bg-raised transition-colors data-[state=checked]:bg-primary', className)} {...p}>
      <SwitchPrimitive.Thumb className="pointer-events-none block size-4 translate-x-[3px] rounded-[5px] bg-muted transition-transform duration-200 [transition-timing-function:var(--ease-out)] data-[state=checked]:translate-x-[21px] data-[state=checked]:bg-white" />
    </SwitchPrimitive.Root>
  )
}
