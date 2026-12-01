import * as SliderPrimitive from '@radix-ui/react-slider'
export function Slider(p: SliderPrimitive.SliderProps) {
  return (
    <SliderPrimitive.Root className="relative flex h-6 w-full touch-none select-none items-center" {...p}>
      <SliderPrimitive.Track className="relative h-[3px] grow overflow-hidden rounded-full bg-border">
        <SliderPrimitive.Range className="absolute h-full bg-foreground" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb aria-label="Value" className="block size-4 rounded-full bg-foreground focus-visible:outline-2" />
    </SliderPrimitive.Root>
  )
}
