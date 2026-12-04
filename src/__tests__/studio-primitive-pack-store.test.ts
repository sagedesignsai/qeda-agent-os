/**
 * __tests__/studio-primitive-pack-store.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Install, reload, enable/disable and remove for content primitive packs
 * (phase 6), against a real SQLite database and a temporary packs folder.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { applyMigrations } from '../main/db/schema';
import { useTestDatabase } from '../main/db/client';
import {
  installPrimitivePackFromFolder,
  listPrimitivePackSummaries,
  loadInstalledPrimitivePacks,
  setPrimitivePackEnabled,
  uninstallPrimitivePack,
} from '../main/studio-primitive-packs';
import { applyInstalledPrimitivePacks } from '../lib/studio/primitives/packs';
import { getPrimitiveRegistry } from '../lib/studio/primitives/registry';
import { hasCodePrimitiveSource } from '../lib/studio/primitives/code/sources';
import {
  insertPrimitive,
  setPrimitiveVars,
} from '../lib/studio/editing/primitives';
import { DEFAULT_STUDIO_STYLING, type StudioTake } from '../lib/studio-types';

const FIXTURE = path.join(
  __dirname,
  '..',
  '__fixtures__',
  'studio-primitive-pack',
);
const PULSE_ID = 'qeda.sample/pulse';

type JsonObject = Record<string, unknown>;

function emptyTake(): StudioTake {
  return {
    id: 'take-1',
    projectId: null,
    title: 'Demo',
    description: null,
    sourceType: 'screen',
    sourceName: null,
    durationMs: 10_000,
    videoPath: '',
    audioPath: null,
    mouseEventsPath: null,
    cuts: [],
    zooms: [],
    captions: [],
    effects: [],
    overlays: [],
    styling: DEFAULT_STUDIO_STYLING,
    socialKit: null,
    createdAt: 0,
    updatedAt: 0,
    tracks: [],
    mediaAssets: [],
  };
}

let db: Database.Database;
let scratch: string;
let root: string;

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  applyMigrations(db);
  useTestDatabase(db);
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'qeda-packs-'));
  root = path.join(scratch, 'packs');
});

afterEach(() => {
  applyInstalledPrimitivePacks([]);
  // @ts-expect-error reset test db
  useTestDatabase(null);
  db.close();
  fs.rmSync(scratch, { recursive: true, force: true });
});

function copyFixture(name = 'source'): string {
  const dir = path.join(scratch, name);
  fs.cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}

function editJson(file: string, patch: (value: JsonObject) => void): void {
  const value = JSON.parse(fs.readFileSync(file, 'utf8')) as JsonObject;
  patch(value);
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function installedRowCount(): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS count FROM studio_primitive_packs')
      .get() as { count: number }
  ).count;
}

function sampleSummary() {
  const summary = listPrimitivePackSummaries().find(
    (item) => item.packId === 'qeda.sample',
  );
  if (!summary) throw new Error('qeda.sample is not listed');
  return summary;
}

describe('installing a pack', () => {
  it('lists the built-in pack alongside installed ones', () => {
    expect(listPrimitivePackSummaries()[0]).toMatchObject({
      source: 'builtin',
      status: 'builtin',
    });
  });

  it('copies a validated pack under the packs root and activates its primitive', () => {
    const outcome = installPrimitivePackFromFolder(FIXTURE, root);

    expect(outcome.status).toBe('installed');
    expect(getPrimitiveRegistry().get(PULSE_ID)?.version).toBe('1.0.0');
    expect(hasCodePrimitiveSource('code/qeda.sample/pulse/1.0.0')).toBe(true);
    expect(
      fs.existsSync(
        path.join(root, 'qeda.sample', '1.0.0', 'sources', 'pulse.js'),
      ),
    ).toBe(true);
    expect(sampleSummary()).toMatchObject({
      status: 'active',
      enabled: true,
      source: 'installed',
      primitiveCount: 1,
      license: 'MIT',
    });
  });

  it('rejects a primitive that fails the QA gate, with the reason, and leaves no trace', () => {
    const dir = copyFixture();
    fs.appendFileSync(
      path.join(dir, 'sources', 'pulse.js'),
      '\nvar noise = Math.random();\n',
    );

    const outcome = installPrimitivePackFromFolder(dir, root);

    expect(outcome.status).toBe('rejected');
    if (outcome.status !== 'rejected') return;
    expect(outcome.errors.join('\n')).toMatch(/Math\.random\(\) is forbidden/);
    expect(installedRowCount()).toBe(0);
    expect(fs.existsSync(path.join(root, 'qeda.sample'))).toBe(false);
    expect(getPrimitiveRegistry().get(PULSE_ID)).toBeUndefined();
  });

  it('rejects a pack that claims a built-in pack id', () => {
    const dir = copyFixture();
    editJson(path.join(dir, 'pack.json'), (value) => {
      value.id = 'qeda.core';
    });
    editJson(path.join(dir, 'primitives', 'pulse.json'), (value) => {
      value.id = 'qeda.core/pulse';
      value.execution = { entry: 'code/qeda.core/pulse/1.0.0' };
    });

    const outcome = installPrimitivePackFromFolder(dir, root);

    expect(outcome.status).toBe('rejected');
    if (outcome.status !== 'rejected') return;
    expect(outcome.errors.join('\n')).toMatch(/reserved for a built-in pack/);
  });

  it('refuses a manifest path that escapes the pack folder', () => {
    const dir = copyFixture();
    editJson(path.join(dir, 'pack.json'), (value) => {
      value.primitives = ['primitives/../../escape.json'];
    });

    const outcome = installPrimitivePackFromFolder(dir, root);

    expect(outcome.status).toBe('rejected');
    if (outcome.status !== 'rejected') return;
    expect(outcome.errors.join('\n')).toMatch(/Primitive files live at/);
    expect(installedRowCount()).toBe(0);
  });

  it('keeps two versions side by side, each pinned to its own sandbox source', () => {
    installPrimitivePackFromFolder(FIXTURE, root);
    const next = copyFixture('next');
    editJson(path.join(next, 'pack.json'), (value) => {
      value.version = '1.1.0';
    });
    editJson(path.join(next, 'primitives', 'pulse.json'), (value) => {
      value.version = '1.1.0';
      value.execution = { entry: 'code/qeda.sample/pulse/1.1.0' };
    });

    const outcome = installPrimitivePackFromFolder(next, root);

    expect(outcome.status).toBe('installed');
    const registry = getPrimitiveRegistry();
    expect(registry.get(PULSE_ID, '1.0.0')?.version).toBe('1.0.0');
    expect(registry.get(PULSE_ID)?.version).toBe('1.1.0');
    expect(hasCodePrimitiveSource('code/qeda.sample/pulse/1.0.0')).toBe(true);
    expect(hasCodePrimitiveSource('code/qeda.sample/pulse/1.1.0')).toBe(true);
    expect(installedRowCount()).toBe(2);
  });
});

describe('reloading installed packs', () => {
  it('still resolves an inserted primitive after the app restarts', () => {
    installPrimitivePackFromFolder(FIXTURE, root);
    const inserted = insertPrimitive(emptyTake(), {
      primitiveId: PULSE_ID,
      vars: { label: 'Ship it' },
      startMs: 0,
    });
    expect(inserted.error).toBeUndefined();
    const clipId = inserted.clipIds?.[0];
    expect(clipId).toBeDefined();

    // Simulate a restart: the in-memory registry starts without installed packs.
    applyInstalledPrimitivePacks([]);
    expect(getPrimitiveRegistry().get(PULSE_ID)).toBeUndefined();
    loadInstalledPrimitivePacks(root);

    expect(getPrimitiveRegistry().get(PULSE_ID)?.version).toBe('1.0.0');
    const edited = setPrimitiveVars(inserted.take, {
      clipId: clipId ?? '',
      vars: { label: 'Reloaded' },
    });
    expect(edited.error).toBeUndefined();
    expect(edited.vars).toMatchObject({ label: 'Reloaded' });
  });

  it('re-validates on load and reports a pack whose source was removed', () => {
    installPrimitivePackFromFolder(FIXTURE, root);
    fs.rmSync(path.join(root, 'qeda.sample', '1.0.0', 'sources', 'pulse.js'));

    loadInstalledPrimitivePacks(root);

    expect(getPrimitiveRegistry().get(PULSE_ID)).toBeUndefined();
    expect(sampleSummary()).toMatchObject({ status: 'error' });
    expect(sampleSummary().error).toMatch(/\[missing-source\]/);
  });
});

describe('enabling, disabling and removing packs', () => {
  it('disabling hides the primitive without deleting it; enabling restores it', () => {
    installPrimitivePackFromFolder(FIXTURE, root);

    setPrimitivePackEnabled('qeda.sample', '1.0.0', false, root);
    expect(getPrimitiveRegistry().get(PULSE_ID)).toBeUndefined();
    expect(sampleSummary()).toMatchObject({
      status: 'disabled',
      enabled: false,
    });
    expect(installedRowCount()).toBe(1);

    setPrimitivePackEnabled('qeda.sample', '1.0.0', true, root);
    expect(getPrimitiveRegistry().get(PULSE_ID)?.version).toBe('1.0.0');
    expect(sampleSummary()).toMatchObject({ status: 'active', enabled: true });
  });

  it('removing a pack deletes its row, its files and its sandbox source', () => {
    installPrimitivePackFromFolder(FIXTURE, root);

    uninstallPrimitivePack('qeda.sample', '1.0.0', root);

    expect(installedRowCount()).toBe(0);
    expect(fs.existsSync(path.join(root, 'qeda.sample', '1.0.0'))).toBe(false);
    expect(getPrimitiveRegistry().get(PULSE_ID)).toBeUndefined();
    expect(hasCodePrimitiveSource('code/qeda.sample/pulse/1.0.0')).toBe(false);
  });

  it('refuses to toggle or remove a pack that is not installed', () => {
    expect(() =>
      setPrimitivePackEnabled('qeda.sample', '1.0.0', false, root),
    ).toThrow(/is not installed/);
    expect(() => uninstallPrimitivePack('qeda.sample', '1.0.0', root)).toThrow(
      /is not installed/,
    );
  });
});
