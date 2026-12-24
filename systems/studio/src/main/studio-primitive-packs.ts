import { getStudioHost } from './host.js';
/**
 * main/studio-primitive-packs.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Installs, enables, disables and removes content primitive packs (phase 6).
 *
 * Each installed pack is copied to `<root>/<packId>/<version>/` and tracked in
 * `studio_primitive_packs`. Every enabled pack is validated again on load, so
 * an edited folder cannot bypass the QA gate. After any change, the process-wide
 * registry and the installed-pack set are rebuilt.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import { BUILTIN_PACKS } from '../lib/primitives/builtin-pack.js';
import {
  applyInstalledPrimitivePacks,
  codeSourcePath,
  PACK_ASSET_NAME,
  PACK_MANIFEST_PATH,
  primitiveSlug,
  validatePrimitivePackBundle,
  type InstalledPrimitivePack,
  type PrimitivePackBundle,
  type PrimitivePackInstallRecord,
  type PrimitivePackStatus,
  type PrimitivePackSummary,
  type PrimitivePackValidation,
} from '../lib/primitives/packs.js';

const ASSET_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

interface PackRow {
  pack_id: string;
  version: string;
  name: string;
  author: string | null;
  license: string;
  install_path: string;
  primitive_count: number;
  enabled: number;
}

interface PackFolder {
  bundle: PrimitivePackBundle;
  /** Raw bytes of every file the bundle was read from, for copying on install. */
  files: Map<string, Buffer>;
}

let loadErrors = new Map<string, string>();
let loadedPacks: InstalledPrimitivePack[] = [];

const keyOf = (packId: string, version: string) => `${packId}@${version}`;
const builtinPackIds = () => BUILTIN_PACKS.map((pack) => pack.id);

/** Read a file under `root`, refusing symlinks and anything resolving outside it. */
function readPackFile(root: string, relativePath: string): Buffer | undefined {
  const full = path.join(root, relativePath);
  try {
    if (!fs.lstatSync(full).isFile()) return undefined;
    const realRoot = fs.realpathSync(root);
    const realFile = fs.realpathSync(full);
    if (!realFile.startsWith(realRoot + path.sep)) return undefined;
    return fs.readFileSync(full);
  } catch {
    return undefined;
  }
}

function parseJsonFile(
  label: string,
  buffer: Buffer,
  readErrors: string[],
): unknown {
  try {
    return JSON.parse(buffer.toString('utf8'));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    readErrors.push(`${label}: not valid JSON (${reason})`);
    return undefined;
  }
}

function declaredAssetNames(manifest: unknown): string[] {
  const files = (manifest as { execution?: { files?: unknown } } | undefined)
    ?.execution?.files;
  return Array.isArray(files)
    ? files.filter((name): name is string => typeof name === 'string')
    : [];
}

/** Read a pack folder into a validation bundle. Malformed paths are skipped; the validator reports them. */
export function readPrimitivePackFolder(root: string): PackFolder {
  const files = new Map<string, Buffer>();
  const readErrors: string[] = [];
  const manifests: Record<string, unknown> = {};
  const sources: Record<string, string> = {};
  const assets: Record<string, string> = {};

  const read = (relativePath: string): Buffer | undefined => {
    const buffer = readPackFile(root, relativePath);
    if (buffer) files.set(relativePath, buffer);
    return buffer;
  };

  let pack: unknown;
  const packBuffer = read('pack.json');
  if (packBuffer) pack = parseJsonFile('pack.json', packBuffer, readErrors);
  else readErrors.push('pack.json: not found');

  const listed = (pack as { primitives?: unknown } | undefined)?.primitives;
  for (const manifestPath of Array.isArray(listed) ? listed : []) {
    if (
      typeof manifestPath !== 'string' ||
      !PACK_MANIFEST_PATH.test(manifestPath)
    )
      continue;
    const manifestBuffer = read(manifestPath);
    if (!manifestBuffer) continue;
    const manifest = parseJsonFile(manifestPath, manifestBuffer, readErrors);
    if (manifest === undefined) continue;
    manifests[manifestPath] = manifest;

    const { id, kind } = manifest as { id?: unknown; kind?: unknown };
    const slug = typeof id === 'string' ? primitiveSlug(id) : undefined;
    if (kind !== 'code' || !slug) continue;

    const sourcePath = codeSourcePath(slug);
    const sourceBuffer = read(sourcePath);
    if (sourceBuffer) sources[sourcePath] = sourceBuffer.toString('utf8');

    for (const name of declaredAssetNames(manifest)) {
      if (!PACK_ASSET_NAME.test(name)) continue;
      const assetPath = `assets/${name}`;
      const assetBuffer = read(assetPath);
      if (!assetBuffer) continue;
      const mime = ASSET_MIME_TYPES[path.extname(name).toLowerCase()];
      if (!mime) {
        readErrors.push(`${assetPath}: unsupported image type`);
        continue;
      }
      assets[assetPath] =
        `data:${mime};base64,${assetBuffer.toString('base64')}`;
    }
  }

  return { bundle: { pack, manifests, sources, assets, readErrors }, files };
}

/** Resolve `relativePath` under `root`, refusing anything that escapes it. */
function resolveInside(root: string, relativePath: string): string {
  const base = path.resolve(root);
  const resolved = path.resolve(base, relativePath);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error('Pack path escapes the packs folder');
  }
  return resolved;
}

function selectRows(): PackRow[] {
  return getStudioHost().getDb()
    .prepare(
      `SELECT pack_id, version, name, author, license, install_path, primitive_count, enabled
         FROM studio_primitive_packs
        ORDER BY pack_id, version`,
    )
    .all() as PackRow[];
}

function findRow(packId: string, version: string): PackRow | undefined {
  return getStudioHost().getDb()
    .prepare(
      `SELECT pack_id, version, name, author, license, install_path, primitive_count, enabled
         FROM studio_primitive_packs
        WHERE pack_id = ? AND version = ?`,
    )
    .get(packId, version) as PackRow | undefined;
}

function validateStoredRow(
  root: string,
  row: PackRow,
): PrimitivePackValidation {
  const { bundle } = readPrimitivePackFolder(
    resolveInside(root, row.install_path),
  );
  const validation = validatePrimitivePackBundle(bundle, {
    reservedPackIds: builtinPackIds(),
  });
  if (
    validation.ok &&
    (validation.installed.pack.id !== row.pack_id ||
      validation.installed.pack.version !== row.version)
  ) {
    return {
      ok: false,
      errors: [`pack.json: expected ${row.pack_id}@${row.version}`],
      warnings: [],
    };
  }
  return validation;
}

/** Re-validate every enabled pack from disk, then activate the ones that pass. */
function refreshRegistry(root: string): void {
  const nextLoaded: InstalledPrimitivePack[] = [];
  const nextErrors = new Map<string, string>();

  for (const row of selectRows()) {
    if (!row.enabled) continue;
    const validation = validateStoredRow(root, row);
    if (validation.ok) nextLoaded.push(validation.installed);
    else
      nextErrors.set(
        keyOf(row.pack_id, row.version),
        validation.errors.join('\n'),
      );
  }

  loadedPacks = nextLoaded;
  loadErrors = nextErrors;
  applyInstalledPrimitivePacks(nextLoaded);
}

function summarizeRow(row: PackRow): PrimitivePackSummary {
  const error = loadErrors.get(keyOf(row.pack_id, row.version)) ?? null;
  const enabled = row.enabled === 1;
  const status: PrimitivePackStatus = !enabled
    ? 'disabled'
    : error
      ? 'error'
      : 'active';
  return {
    packId: row.pack_id,
    version: row.version,
    name: row.name,
    author: row.author,
    license: row.license,
    source: 'installed',
    status,
    enabled,
    error,
    primitiveCount: row.primitive_count,
  };
}

/** Load (or reload) every enabled installed pack into this process. */
export function loadInstalledPrimitivePacks(root: string): void {
  refreshRegistry(root);
}

/** The validated, enabled packs currently applied in this process. */
export function getLoadedPrimitivePacks(): InstalledPrimitivePack[] {
  return loadedPacks;
}

export function listPrimitivePackSummaries(): PrimitivePackSummary[] {
  const builtin: PrimitivePackSummary[] = BUILTIN_PACKS.map((pack) => ({
    packId: pack.id,
    version: pack.version,
    name: pack.name,
    author: pack.author ?? null,
    license: pack.license ?? null,
    source: 'builtin',
    status: 'builtin',
    enabled: true,
    error: null,
    primitiveCount: pack.primitives.length,
  }));
  return [...builtin, ...selectRows().map(summarizeRow)];
}

/** Validate a pack folder through the QA gate and, when it passes, install it enabled. */
export function installPrimitivePackFromFolder(
  sourceDir: string,
  root: string,
): PrimitivePackInstallRecord {
  const { bundle, files } = readPrimitivePackFolder(sourceDir);
  const validation = validatePrimitivePackBundle(bundle, {
    reservedPackIds: builtinPackIds(),
  });
  if (!validation.ok) {
    return {
      status: 'rejected',
      errors: validation.errors,
      warnings: validation.warnings,
    };
  }

  const { pack } = validation.installed;
  const installPath = path.join(pack.id, pack.version);
  const target = resolveInside(root, installPath);
  fs.rmSync(target, { recursive: true, force: true });
  for (const [relativePath, buffer] of files) {
    const destination = path.join(target, relativePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, buffer);
  }

  getStudioHost().getDb()
    .prepare(
      `INSERT INTO studio_primitive_packs
         (pack_id, version, name, author, license, install_path, primitive_count, enabled, installed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT (pack_id, version) DO UPDATE SET
         name = excluded.name,
         author = excluded.author,
         license = excluded.license,
         install_path = excluded.install_path,
         primitive_count = excluded.primitive_count,
         installed_at = excluded.installed_at`,
    )
    .run(
      pack.id,
      pack.version,
      pack.name,
      pack.author ?? null,
      pack.license ?? '',
      installPath,
      pack.primitives.length,
      Date.now(),
    );

  refreshRegistry(root);
  const summary = listPrimitivePackSummaries().find(
    (item) =>
      item.source === 'installed' &&
      item.packId === pack.id &&
      item.version === pack.version,
  );
  if (!summary) {
    return {
      status: 'rejected',
      errors: ['Pack was not recorded after install'],
      warnings: [],
    };
  }
  return { status: 'installed', pack: summary, warnings: validation.warnings };
}

export function setPrimitivePackEnabled(
  packId: string,
  version: string,
  enabled: boolean,
  root: string,
): PrimitivePackSummary[] {
  const result = getStudioHost().getDb()
    .prepare(
      'UPDATE studio_primitive_packs SET enabled = ? WHERE pack_id = ? AND version = ?',
    )
    .run(enabled ? 1 : 0, packId, version);
  if (result.changes === 0) {
    throw new Error(`Primitive pack ${packId}@${version} is not installed`);
  }
  refreshRegistry(root);
  return listPrimitivePackSummaries();
}

export function uninstallPrimitivePack(
  packId: string,
  version: string,
  root: string,
): PrimitivePackSummary[] {
  const row = findRow(packId, version);
  if (!row) {
    throw new Error(`Primitive pack ${packId}@${version} is not installed`);
  }
  getStudioHost().getDb()
    .prepare(
      'DELETE FROM studio_primitive_packs WHERE pack_id = ? AND version = ?',
    )
    .run(packId, version);
  fs.rmSync(resolveInside(root, row.install_path), {
    recursive: true,
    force: true,
  });
  refreshRegistry(root);
  return listPrimitivePackSummaries();
}
