/**
 * Shared pointer/touch/keyboard surface for the picker controls.
 *
 * Adapted from react-colorful 5.9.0 (MIT). The original handles touch vs mouse
 * discrimination, iframe-relative positions, passive touch listeners, and the
 * release-outside-the-window case. See THIRD_PARTY_NOTICES.md.
 */

import React, { useCallback, useEffect, useMemo, useRef } from 'react';

import { cn } from '@/lib/utils';

import { clamp } from './color';

export interface Interaction {
  left: number;
  top: number;
}

const isTouch = (event: MouseEvent | TouchEvent): event is TouchEvent =>
  'touches' in event;

const getTouchPoint = (touches: TouchList, touchId: null | number): Touch => {
  for (let index = 0; index < touches.length; index += 1) {
    if (touches[index].identifier === touchId) return touches[index];
  }
  return touches[0];
};

const getParentWindow = (node?: HTMLDivElement | null): Window =>
  (node && node.ownerDocument.defaultView) || self;

const getRelativePosition = (
  node: HTMLDivElement,
  event: MouseEvent | TouchEvent,
  touchId: null | number,
): Interaction => {
  const rect = node.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return { left: 0, top: 0 };

  const pointer = isTouch(event)
    ? getTouchPoint(event.touches, touchId)
    : (event as MouseEvent);

  return {
    left: clamp(
      (pointer.pageX - (rect.left + getParentWindow(node).pageXOffset)) /
        rect.width,
    ),
    top: clamp(
      (pointer.pageY - (rect.top + getParentWindow(node).pageYOffset)) /
        rect.height,
    ),
  };
};

const preventDefaultMove = (event: MouseEvent | TouchEvent): void => {
  if (!isTouch(event)) event.preventDefault();
};

function useEventCallback<T>(callback: (value: T) => void): (value: T) => void {
  const ref = useRef(callback);

  useEffect(() => {
    ref.current = callback;
  });

  return useCallback((value: T) => {
    ref.current(value);
  }, []);
}

export interface InteractiveProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  'onKeyDown' | 'onKeyUp'
> {
  onMove: (interaction: Interaction) => void;
  onKey: (offset: Interaction) => void;
  onEnd?: () => void;
}

export const Interactive = React.memo(function Interactive({
  onMove,
  onKey,
  onEnd,
  className,
  ...rest
}: InteractiveProps) {
  const container = useRef<HTMLDivElement>(null);
  const onMoveCallback = useEventCallback<Interaction>(onMove);
  const onKeyCallback = useEventCallback<Interaction>(onKey);
  const onEndCallback = useEventCallback<void>(() => onEnd?.());
  const touchId = useRef<null | number>(null);

  const [handleMoveStart, handleKeyDown, handleKeyUp, toggleDocumentEvents] =
    useMemo(() => {
      // Browsers fire compatibility mouse events right after a tap, so mouse
      // input is ignored for a short while after a touch instead of forever.
      let hasTouch = false;
      let lastTouch = 0;

      const handleMoveStart = (event: React.MouseEvent | React.TouchEvent) => {
        const element = container.current;
        const nativeEvent = event.nativeEvent;

        if (
          !element ||
          (!isTouch(nativeEvent) &&
            (nativeEvent.button || Date.now() - lastTouch < 800))
        ) {
          return;
        }

        preventDefaultMove(nativeEvent);
        toggleDocumentEvents(false);
        hasTouch = isTouch(nativeEvent);

        if (isTouch(nativeEvent)) {
          lastTouch = Date.now();
          const changedTouches = nativeEvent.changedTouches || [];
          if (changedTouches.length) {
            touchId.current = changedTouches[0].identifier;
          }
        }

        element.focus();
        toggleDocumentEvents(true);
        onMoveCallback(
          getRelativePosition(element, nativeEvent, touchId.current),
        );
      };

      const handleMove = (event: MouseEvent | TouchEvent) => {
        if (isTouch(event)) lastTouch = Date.now();
        preventDefaultMove(event);

        // `mouseup`/`touchend` never fire if the pointer is released outside
        // the window, so also stop when the buttons/touches are gone.
        const isDown = isTouch(event)
          ? event.touches.length > 0
          : event.buttons > 0;

        if (isDown && container.current) {
          onMoveCallback(
            getRelativePosition(container.current, event, touchId.current),
          );
        } else {
          toggleDocumentEvents(false);
          onEndCallback();
        }
      };

      const handleMoveEnd = () => {
        if (hasTouch) lastTouch = Date.now();
        toggleDocumentEvents(false);
        onEndCallback();
      };

      const handleKeyDown = (event: React.KeyboardEvent) => {
        const step = event.shiftKey ? 0.1 : 0.05;
        const offsets: Record<string, Interaction> = {
          ArrowLeft: { left: -step, top: 0 },
          ArrowRight: { left: step, top: 0 },
          ArrowUp: { left: 0, top: -step },
          ArrowDown: { left: 0, top: step },
        };
        const offset = offsets[event.key];

        if (!offset) return;
        event.preventDefault();
        onKeyCallback(offset);
      };

      const handleKeyUp = (event: React.KeyboardEvent) => {
        if (event.key.startsWith('Arrow')) onEndCallback();
      };

      function toggleDocumentEvents(state?: boolean) {
        const element = container.current;
        const parentWindow = getParentWindow(element);
        const toggleEvent = state
          ? parentWindow.addEventListener
          : parentWindow.removeEventListener;

        toggleEvent(hasTouch ? 'touchmove' : 'mousemove', handleMove);
        toggleEvent(hasTouch ? 'touchend' : 'mouseup', handleMoveEnd);
        if (hasTouch) toggleEvent('touchcancel', handleMoveEnd);
      }

      return [
        handleMoveStart,
        handleKeyDown,
        handleKeyUp,
        toggleDocumentEvents,
      ] as const;
    }, [onKeyCallback, onMoveCallback, onEndCallback]);

  useEffect(() => {
    return () => toggleDocumentEvents(false);
  }, [toggleDocumentEvents]);

  return (
    <div
      {...rest}
      ref={container}
      tabIndex={rest.tabIndex ?? 0}
      role={rest.role ?? 'slider'}
      onTouchStart={handleMoveStart}
      onMouseDown={handleMoveStart}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      className={cn(
        'absolute inset-0 touch-none rounded-[inherit] outline-none',
        className,
      )}
    />
  );
});
