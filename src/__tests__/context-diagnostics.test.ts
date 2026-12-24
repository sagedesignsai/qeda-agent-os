/**
 * __tests__/context-diagnostics.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The /tools/diagnostics IPC payload must stay typed and populated from live
 * session/token state, including the empty-session path.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import { applyMigrations } from '../main/db/schema';
import { useTestDatabase } from '../main/db/client';
import { createSession, upsertMessage } from '../main/db/sessions';
import { recordTokenUsage } from '../main/db/token-usage';
import {
  collectContextDiagnostics,
  emptyContextDiagnostics,
} from '../main/ipc/handlers/context-diagnostics';

describe('context diagnostics', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    applyMigrations(db);
    useTestDatabase(db);
  });

  afterEach(() => {
    db.close();
  });

  it('returns a clean typed snapshot when no session exists', () => {
    const data = collectContextDiagnostics();
    expect(data.currentSession).toEqual(emptyContextDiagnostics().currentSession);
    expect(data.pruningHistory).toEqual([]);
    expect(Array.isArray(data.monthlyTrend)).toBe(true);
    expect(Array.isArray(data.warnings)).toBe(true);
    expect(data.modelSpecs.provider).toBeTruthy();
    expect(data.modelSpecs.model).toBeTruthy();
  });

  it('reports live message counts and token usage for a session', () => {
    const session = createSession('Diagnostics');
    upsertMessage(session.id, {
      id: 'm1',
      role: 'user',
      parts: [{ type: 'text', text: 'Hello diagnostics' }],
    });
    recordTokenUsage(db, session.id, 1, 'openai', 'gpt-4o-mini', {
      inputTokens: 12,
      outputTokens: 8,
    });

    const data = collectContextDiagnostics(session.id);
    expect(data.currentSession.messageCount).toBe(1);
    expect(data.currentSession.estimatedTokens).toBeGreaterThan(0);
    expect(data.monthlyTrend.length).toBeGreaterThan(0);
    expect(data.monthlyTrend[0]?.tokens).toBeGreaterThan(0);
    expect(data.pruningHistory).toEqual([]);
  });
});
