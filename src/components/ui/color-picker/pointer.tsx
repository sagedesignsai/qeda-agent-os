import { cn } from '@/lib/utils';

export interface PointerProps {
  left: number;
  top?: number;
  color: string;
  className?: string;
}

export function Pointer({ left, top = 0.5, color, className }: PointerProps) {
  return (
    <div
      className={cn(
        'pointer-events-none absolute z-10 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_3px_rgba(0,0,0,0.45)]',
        className,
      )}
      style={{
        left: `${left * 100}%`,
        top: `${top * 100}%`,
        backgroundColor: color,
      }}
    />
  );
}
