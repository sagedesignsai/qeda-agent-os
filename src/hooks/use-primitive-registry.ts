/**
 * hooks/use-primitive-registry.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The shared primitive shelf, re-rendering its consumers when installed packs
 * change.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useSyncExternalStore } from 'react';
import {
  getPrimitiveRegistry,
  subscribePrimitiveRegistry,
  type PrimitiveRegistry,
} from '@/lib/studio/primitives/registry';

export function usePrimitiveRegistry(): PrimitiveRegistry {
  return useSyncExternalStore(
    subscribePrimitiveRegistry,
    getPrimitiveRegistry,
    getPrimitiveRegistry,
  );
}
