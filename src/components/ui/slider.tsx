'use client';

import * as React from 'react';
import { cn } from 'cn';
import { Slider as SliderPrimitive } from 'radix-ui';

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  'aria-label': ariaLabel,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root>) {
  const _values = React.useMemo(
    () =>
      Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [min, max],
    [value, defaultValue, min, max],
  );

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        'group/slider relative flex w-full touch-none cursor-pointer items-center select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col',
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative grow overflow-hidden rounded-full bg-muted/80 transition-[height,width,background-color] duration-200 group-hover/slider:bg-primary/15 group-hover/slider:data-horizontal:h-1 group-hover/slider:data-vertical:w-1 data-horizontal:h-[3px] data-horizontal:w-full data-vertical:h-full data-vertical:w-[3px]"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute bg-primary shadow-[0_0_6px_color-mix(in_oklab,var(--primary)_35%,transparent)] transition-colors duration-200 select-none data-horizontal:h-full data-vertical:w-full"
        />
      </SliderPrimitive.Track>
      {Array.from({ length: _values.length }, (_, index) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          key={index}
          aria-label={ariaLabel}
          className="relative block size-3 shrink-0 scale-75 rounded-full border border-primary/70 bg-background opacity-0 shadow-sm transition-[opacity,transform,box-shadow] duration-200 ease-out select-none after:absolute after:-inset-2 group-hover/slider:scale-100 group-hover/slider:opacity-100 focus-visible:scale-100 focus-visible:opacity-100 focus-visible:ring-4 focus-visible:ring-primary/25 focus-visible:outline-hidden active:scale-110 active:opacity-100 disabled:pointer-events-none disabled:opacity-50 [@media(hover:none)]:scale-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none"
        />
      ))}
    </SliderPrimitive.Root>
  );
}

export { Slider };
