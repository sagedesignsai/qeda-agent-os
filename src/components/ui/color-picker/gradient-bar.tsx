/**
 * Editable gradient stop bar. The interaction model follows
 * react-best-gradient-color-picker 3.0.14 (MIT), rebuilt with pointer events
 * and this app's design tokens. See THIRD_PARTY_NOTICES.md.
 */

import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

import {
  clamp,
  colorAtPosition,
  createStopId,
  gradientToBarCss,
  round,
  sortStops,
  type GradientStop,
} from './color';

export interface GradientBarProps {
  stops: GradientStop[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onChange: (stops: GradientStop[]) => void;
  onAdd: (stop: GradientStop) => void;
  onRemove: (id: string) => void;
  onDragEnd?: () => void;
}

export function GradientBar({
  stops,
  selectedId,
  onSelect,
  onChange,
  onAdd,
  onRemove,
  onDragEnd,
}: GradientBarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const stopsRef = useRef(stops);
  const onChangeRef = useRef(onChange);
  const onDragEndRef = useRef(onDragEnd);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  useEffect(() => {
    stopsRef.current = stops;
  }, [stops]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onDragEndRef.current = onDragEnd;
  }, [onDragEnd]);

  const positionFromClientX = (clientX: number): number => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
  };

  useEffect(() => {
    if (!draggingId) return;

    const handleMove = (event: PointerEvent) => {
      const rect = barRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return;

      const position = clamp(
        ((event.clientX - rect.left) / rect.width) * 100,
        0,
        100,
      );

      onChangeRef.current(
        stopsRef.current.map((stop) =>
          stop.id === draggingId ? { ...stop, position } : stop,
        ),
      );
    };

    const handleUp = () => {
      setDraggingId(null);
      onDragEndRef.current?.();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);

    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [draggingId]);

  const handleBarPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingId) return;
    event.preventDefault();

    const position = positionFromClientX(event.clientX);
    const stop: GradientStop = {
      id: createStopId(),
      color: colorAtPosition(stops, position),
      position,
    };

    onAdd(stop);
    setDraggingId(stop.id);
  };

  const handleStopPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    id: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus();
    onSelect(id);
    setDraggingId(id);
  };

  const handleStopKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    stop: GradientStop,
  ) => {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onRemove(stop.id);
      return;
    }

    const step = event.shiftKey ? 5 : 1;
    let position: number | null = null;

    if (event.key === 'ArrowLeft') position = stop.position - step;
    if (event.key === 'ArrowRight') position = stop.position + step;
    if (event.key === 'Home') position = 0;
    if (event.key === 'End') position = 100;
    if (position === null) return;

    event.preventDefault();
    onSelect(stop.id);
    onChange(
      stops.map((item) =>
        item.id === stop.id
          ? { ...item, position: clamp(position ?? 0, 0, 100) }
          : item,
      ),
    );
    onDragEnd?.();
  };

  return (
    <div className="relative select-none py-2">
      <div className="relative h-3 rounded-full ring-1 ring-black/10 ring-inset">
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full"
          style={{
            backgroundImage:
              'repeating-conic-gradient(#d4d4d8 0% 25%, #fafafa 0% 50%)',
            backgroundSize: '8px 8px',
          }}
        />
        <div
          ref={barRef}
          className="absolute inset-0 cursor-copy rounded-full"
          style={{ backgroundImage: gradientToBarCss(stops) }}
          onPointerDown={handleBarPointerDown}
          aria-hidden="true"
        />
      </div>

      {sortStops(stops).map((stop) => {
        const selected = stop.id === selectedId;
        return (
          <button
            key={stop.id}
            type="button"
            role="slider"
            aria-label={`Gradient stop at ${Math.round(stop.position)}%`}
            aria-valuetext={`${round(stop.position, 1)}%`}
            aria-valuenow={round(stop.position, 1)}
            aria-valuemin={0}
            aria-valuemax={100}
            title={`${Math.round(stop.position)}%`}
            onPointerDown={(event) => handleStopPointerDown(event, stop.id)}
            onKeyDown={(event) => handleStopKeyDown(event, stop)}
            className={cn(
              'absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 touch-none overflow-hidden rounded-full border-2 border-white shadow-[0_1px_3px_rgba(0,0,0,0.4)] outline-none',
              'ring-1 ring-black/20 focus-visible:ring-2 focus-visible:ring-ring',
              selected && 'z-10 scale-110 ring-2 ring-ring',
            )}
            style={{ left: `${stop.position}%` }}
          >
            <span
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                backgroundImage:
                  'repeating-conic-gradient(#d4d4d8 0% 25%, #fafafa 0% 50%)',
                backgroundSize: '6px 6px',
              }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-0"
              style={{ backgroundColor: stop.color }}
            />
          </button>
        );
      })}
    </div>
  );
}
