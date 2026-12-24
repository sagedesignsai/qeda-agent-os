/**
 * Renderer-side adapters for chat chrome that still lives in the desktop shell.
 * Motion never imports `src/`; the desktop binds these components at boot.
 */

import { createElement, type ComponentType } from 'react';

export interface MotionRendererHost {
  MessageList: ComponentType<any>;
}

let bound: MotionRendererHost | null = null;

export function bindMotionRendererHost(host: MotionRendererHost): void {
  bound = host;
}

export function getMotionRendererHost(): MotionRendererHost {
  if (!bound) {
    throw new Error(
      'Motion renderer host is not bound. Call bindMotionRendererHost() during renderer boot.',
    );
  }
  return bound;
}

export function MessageList(props: Record<string, unknown>) {
  return createElement(getMotionRendererHost().MessageList, props);
}
