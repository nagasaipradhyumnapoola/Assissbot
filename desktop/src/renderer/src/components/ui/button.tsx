import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] text-[13px] font-medium disabled:pointer-events-none disabled:opacity-40 cursor-default [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:opacity-90',
        secondary: 'surface-highlight bg-raised text-foreground border border-border hover:bg-card',
        outline: 'border border-border bg-transparent hover:bg-raised',
        ghost: 'hover:bg-raised text-muted hover:text-foreground',
        destructive: 'bg-stop text-white hover:opacity-90'
      },
      size: {
        default: 'h-9 px-3.5',
        sm: 'h-8 px-3 text-[12px] rounded-[8px]',
        lg: 'h-11 px-5 text-[13.5px]',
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
