/**
 * main/builder-references-store.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * In-memory references attached to a Model Builder session. The renderer also
 * sends the descriptors with each turn; this store makes them available to the
 * agent tools without a round trip.
 */

import type { BuilderReference } from '../lib/builder/references';

class BuilderReferenceStore {
  private sessions = new Map<string, BuilderReference[]>();

  set(sessionId: string, reference: BuilderReference): void {
    const list = this.sessions.get(sessionId) ?? [];
    this.sessions.set(sessionId, [...list.filter((item) => item.id !== reference.id), reference]);
  }

  list(sessionId: string): BuilderReference[] {
    return [...(this.sessions.get(sessionId) ?? [])];
  }

  clear(sessionId: string): void {
    this.sessions.delete(sessionId);
  }
}

export const builderReferenceStore = new BuilderReferenceStore();