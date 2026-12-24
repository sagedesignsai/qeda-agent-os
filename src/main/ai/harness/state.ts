/**
 * main/ai/harness/state.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * App-state helpers for the headless harness.
 *
 * The real app state is the SQLite database (`getDb()`) plus files under the
 * Electron `userData` directory. These helpers count rows for change detection,
 * dump a full JSON snapshot for the state artifact, and copy generated files
 * into the run's output directory. They never write to a parallel store.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../../db/client';
import { getRawSettings } from '../settings';

export interface StateDirPaths {
  stateDir: string;
  outDir: string;
  tracePath: string;
  statePath: string;
  messagesPath: string;
  artifactsDir: string;
}

function safeTableName(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Row counts for every user table. Cheap enough to diff after each tool call. */
export function dbTableCounts(): Record<string, number> {
  try {
    const db = getDb();
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .all() as Array<{ name: string }>;
    const counts: Record<string, number> = {};
    for (const table of tables) {
      try {
        const row = db
          .prepare(`SELECT COUNT(*) AS count FROM ${safeTableName(table.name)}`)
          .get() as { count: number };
        counts[table.name] = row.count;
      } catch {
        counts[table.name] = -1;
      }
    }
    return counts;
  } catch {
    return {};
  }
}

/** Tables whose row counts changed between two snapshots. */
export function diffTableCounts(
  before: Record<string, number>,
  after: Record<string, number>,
): Array<{ table: string; before: number; after: number }> {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changes: Array<{ table: string; before: number; after: number }> = [];
  for (const table of names) {
    const a = before[table] ?? 0;
    const b = after[table] ?? 0;
    if (a !== b) changes.push({ table, before: a, after: b });
  }
  return changes;
}

function serializeCell(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return {
      __binary: true,
      byteLength: value.byteLength,
      base64: Buffer.from(value).toString('base64'),
    };
  }
  if (Buffer.isBuffer(value)) {
    return {
      __binary: true,
      byteLength: value.byteLength,
      base64: value.toString('base64'),
    };
  }
  return value;
}

/** Full database dump as plain JSON (binary cells are base64-tagged). */
export function dumpDatabase(): Record<string, unknown[]> {
  const db = getDb();
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    )
    .all() as Array<{ name: string }>;
  const out: Record<string, unknown[]> = {};
  for (const table of tables) {
    try {
      const rows = db
        .prepare(`SELECT * FROM ${safeTableName(table.name)}`)
        .all() as Array<Record<string, unknown>>;
      out[table.name] = rows.map((row) => {
        const converted: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(row)) {
          converted[key] = serializeCell(value);
        }
        return converted;
      });
    } catch {
      out[table.name] = [];
    }
  }
  return out;
}

function walkFiles(root: string, current = root, acc: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(current, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      walkFiles(root, full, acc);
    } else if (entry.isFile()) {
      acc.push(full);
    }
  }
  return acc;
}

function isDatabaseFile(baseName: string): boolean {
  return (
    baseName === 'qeda.db' ||
    baseName === 'qeda.db-wal' ||
    baseName === 'qeda.db-shm' ||
    baseName === 'vellum.db'
  );
}

/** Files under the state directory that are app data (not the DB itself). */
export function listStateArtifacts(stateDir: string): Array<{ path: string; sizeBytes: number }> {
  return walkFiles(stateDir)
    .map((full) => {
      const rel = path.relative(stateDir, full).split(path.sep).join('/');
      let sizeBytes = 0;
      try {
        sizeBytes = fs.statSync(full).size;
      } catch {
        // ignore vanished files
      }
      return { path: rel, sizeBytes, full };
    })
    .filter((entry) => !isDatabaseFile(path.basename(entry.full)))
    .filter((entry) => entry.path !== 'settings.json')
    .map(({ path: rel, sizeBytes }) => ({ path: rel, sizeBytes }));
}

/** Write state.json, messages.json, artifacts/ and return their paths. */
export function writeRunArtifacts(params: {
  stateDir: string;
  outDir: string;
  messages: unknown[];
  sessionId: string;
}): {
  statePath: string;
  messagesPath: string;
  artifactsDir: string;
  artifactFiles: string[];
} {
  const { stateDir, outDir, messages, sessionId } = params;
  fs.mkdirSync(outDir, { recursive: true });

  let settings: unknown = null;
  try {
    settings = JSON.parse(fs.readFileSync(path.join(stateDir, 'settings.json'), 'utf8'));
  } catch {
    settings = null;
  }

  const artifacts = listStateArtifacts(stateDir);
  const statePath = path.join(outDir, 'state.json');
  fs.writeFileSync(
    statePath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        stateDir,
        sessionId,
        settings,
        database: dumpDatabase(),
        artifacts,
      },
      null,
      2,
    ),
    'utf8',
  );

  const messagesPath = path.join(outDir, 'messages.json');
  fs.writeFileSync(messagesPath, JSON.stringify(messages, null, 2), 'utf8');

  // Copy generated files (graphics, illustrations, project folders, …) out of
  // the state directory so the run folder is self-contained.
  const artifactsDir = path.join(outDir, 'artifacts');
  const copied: string[] = [];
  for (const entry of artifacts) {
    if (entry.path === 'settings.json') continue;
    const source = path.join(stateDir, ...entry.path.split('/'));
    const target = path.join(artifactsDir, ...entry.path.split('/'));
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target);
      copied.push(entry.path);
    } catch {
      // Best-effort copy; the state directory still holds the original.
    }
  }

  return { statePath, messagesPath, artifactsDir, artifactFiles: copied };
}

export function readRawSettingsSafe(): unknown {
  try {
    return getRawSettings();
  } catch {
    return null;
  }
}
