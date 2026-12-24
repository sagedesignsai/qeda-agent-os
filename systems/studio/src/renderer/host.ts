/**
 * Renderer-side adapters for app chrome that still lives in the desktop shell.
 * Studio never imports `src/`; the desktop binds these components at boot.
 */

import type { ComponentType, ReactNode } from 'react';

export interface StudioRendererHost {
  ActiveProjectNotice: ComponentType<Record<string, unknown>>;
  ProjectFileBrowserDialog: ComponentType<any>;
  AssetSearchDialog: ComponentType<any>;
}

let bound: StudioRendererHost | null = null;

export function bindStudioRendererHost(host: StudioRendererHost): void {
  bound = host;
}

export function getStudioRendererHost(): StudioRendererHost {
  if (!bound) {
    throw new Error(
      'Studio renderer host is not bound. Call bindStudioRendererHost() during renderer boot.',
    );
  }
  return bound;
}

export function StudioHostSlot({
  children,
}: {
  children?: ReactNode;
}): ReactNode {
  return children ?? null;
}
