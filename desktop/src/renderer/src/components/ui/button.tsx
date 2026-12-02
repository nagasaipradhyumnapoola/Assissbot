import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[11px] text-[13px] font-medium disabled:pointer-events-none disabled:opacity-40 cursor-pointer [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'btn-shimmer bg-primary text-white hover:bg-[#1d4ed8] shadow-[0_6px_20px_-6px_rgba(37,99,235,0.55)]',
        secondary: 'bg-raised text-foreground hover:bg-[#192338]',
        outline: 'bg-card text-foreground hover:bg-raised',
        ghost: 'hover:bg-raised text-muted hover:text-foreground',
        destructive: 'bg-stop text-white hover:opacity-90'
      },
      size: {
        default: 'h-9 px-4',
        sm: 'h-8 px-3 text-[12px] rounded-[9px]',
        lg: 'h-11 px-6 text-[13.5px]',
        icon: 'size-9'
      }
    },
    defaultVariants: { variant: 'default', size: 'default' }
  }
)

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { asChild?: boolean }

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button'
  return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
})
Button.displayName = 'Button'
