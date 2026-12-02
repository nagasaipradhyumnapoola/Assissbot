import * as SliderPrimitive from '@radix-ui/react-slider'

export function Slider(p: SliderPrimitive.SliderProps) {
  return (
    <SliderPrimitive.Root className="relative flex h-6 w-full touch-none select-none items-center" {...p}>
      <SliderPrimitive.Track className="relative h-[4px] grow overflow-hidden rounded-[3px] bg-raised">
        <SliderPrimitive.Range className="absolute h-full bg-primary" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb aria-label="Value" className="block size-3.5 rounded-[5px] bg-white shadow-sm focus-visible:outline-2" />
    </SliderPrimitive.Root>
  )
}
