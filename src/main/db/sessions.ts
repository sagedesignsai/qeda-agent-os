/**
 * db/sessions.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * CRUD helpers for chat sessions and their messages.
 * All functions are synchronous (better-sqlite3 is sync by design).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { UIMessage } from 'ai';
import { randomUUID } from 'node:crypto';
import { getDb } from './client.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Session {
  id: string;
  title: string;
  /** Owning project, or null when unassigned. */
  project_id: string | null;
  /**
   * JSON-serialised `ChatContext` (page / notebook / research run bound to the
   * conversation), or null when unbound. Persisted so the binding survives
   * leaving the page and restarting the app.
   */
  context_json: string | null;
  created_at: number;
  updated_at: number;
}

export interface PersistedMessage {
  id: string;
  session_id: string;
  role: UIMessage['role'];
  parts_json: string;
  created_at: number;
}

// ─── Sessions ─────────────────────────────────────────────────────────────────

export function createSession(
  title = 'New Chat',
  projectId: string | null = null,
): Session {
  const db = getDb();
  const id = randomUUID();
  db.prepare(
    'INSERT INTO sessions (id, title, project_id) VALUES (?, ?, ?)',
  ).run(id, title, projectId);
  return db
    .prepare<[string], Session>('SELECT * FROM sessions WHERE id = ?')
    .get(id)!;
}

/**
 * Create a session with a caller-chosen id, or leave it untouched.
 *
 * Surfaces with a stable session id (the Model Builder keys its thread by
 * project) need the row to exist before the first message is persisted —
 * `messages.session_id` has a foreign key — but must not reset an existing
 * thread's title or project on every mount.
 */
export function ensureSession(
  id: string,
  title = 'New Chat',
  projectId: string | null = null,
): void {
  getDb()
    .prepare(
      'INSERT INTO sessions (id, title, project_id) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING',
    )
    .run(id, title, projectId);
}

export function listSessions(opts?: { projectId?: string | null }): Session[] {
  if (opts?.projectId !== undefined) {
    return getDb()
      .prepare<[string | null], Session>(
        'SELECT * FROM sessions WHERE project_id = ? ORDER BY updated_at DESC',
      )
      .all(opts.projectId);
  }
  return getDb()
    .prepare<[], Session>('SELECT * FROM sessions ORDER BY updated_at DESC')
    .all();
}

export function getSession(id: string): Session | undefined {
  return getDb()
    .prepare<[string], Session>('SELECT * FROM sessions WHERE id = ?')
    .get(id);
}

export function updateSessionTitle(id: string, title: string): void {
  getDb()
    .prepare(
      'UPDATE sessions SET title = ?, updated_at = unixepoch() WHERE id = ?',
    )
    .run(title, id);
}

/** Move a session into a project (or out of one with null). */
export function updateSessionProject(
  id: string,
  projectId: string | null,
): void {
  getDb()
    .prepare(
      'UPDATE sessions SET project_id = ?, updated_at = unixepoch() WHERE id = ?',
    )
    .run(projectId, id);
}

/**
 * Persist (or clear) the workspace context bound to a session.
 *
 * Stored as opaque JSON: the renderer is the only producer and consumer, and
 * the shape is `ChatContext`. `updated_at` is deliberately left alone — binding
 * a page is not conversation activity, and bumping it would reorder the recents
 * list every time a chat is opened.
 */
export function updateSessionContext(
  id: string,
  contextJson: string | null,
): void {
  getDb()
    .prepare('UPDATE sessions SET context_json = ? WHERE id = ?')
    .run(contextJson, id);
}

/**
 * Delete a session and its messages.
 * Returns `true` when a row was actually removed, so callers can skip
 * follow-up work (e.g. a `sessions:changed` broadcast) for a no-op delete.
 */
export function deleteSession(id: string): boolean {
  // CASCADE deletes messages automatically.
  const result = getDb().prepare('DELETE FROM sessions WHERE id = ?').run(id);
  return result.changes > 0;
}

// ─── Messages ─────────────────────────────────────────────────────────────────

/**
 * Persist a UIMessage to the database.
 * Upserts so that partial streaming updates don't create duplicates.
 */
export function upsertMessage(sessionId: string, msg: UIMessage): void {
  getDb()
    .prepare(
      `INSERT INTO messages (id, session_id, role, parts_json)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET parts_json = excluded.parts_json`,
    )
    .run(msg.id, sessionId, msg.role, JSON.stringify(msg.parts));

  // Bump session timestamp.
  getDb()
    .prepare('UPDATE sessions SET updated_at = unixepoch() WHERE id = ?')
    .run(sessionId);
}

/**
 * Load all UIMessages for a session, ordered chronologically.
 */
export function loadMessages(sessionId: string): UIMessage[] {
  const rows = getDb()
    .prepare<[string], PersistedMessage>(
      'SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC',
    )
    .all(sessionId);

  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    parts: JSON.parse(row.parts_json),
  }));
}

/** Delete all messages for a session (keeps session metadata). */
export function clearMessages(sessionId: string): void {
  getDb().prepare('DELETE FROM messages WHERE session_id = ?').run(sessionId);
}

/**
 * Persist the renderer-owned message list for a session.
 *
 * Shared by the `sessions:save-messages` IPC handler and the headless agent
 * harness so both apply the same ensure / clear / upsert rules.
 */
export function saveSessionMessages({
  sessionId,
  messages,
  projectId,
}: {
  sessionId: string;
  messages: UIMessage[];
  projectId?: string | null;
}): void {
  if (!sessionId || !Array.isArray(messages)) return;

  // Ensure the session exists and associate with project if provided
  if (projectId) {
    ensureSession(sessionId, `Voiceover - ${new Date().toLocaleString()}`, projectId);
  } else {
    ensureSession(sessionId);
  }

  // An empty list is the renderer's explicit "conversation cleared":
  // upserts cannot express a deletion, so history would otherwise come
  // back on the next hydration.
  if (messages.length === 0) {
    clearMessages(sessionId);
    return;
  }
  for (const message of messages) {
    if (message?.id && Array.isArray(message.parts)) {
      upsertMessage(sessionId, message);
    }
  }
}
