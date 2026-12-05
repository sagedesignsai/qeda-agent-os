/**
 * lib/studio/primitives/packs.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Validation and activation for installable primitive packs (phase 6).
 *
 * A pack is a folder:
 *
 *   pack.json                 { schemaVersion, id, name, version, author?, license, primitives[] }
 *   primitives/<slug>.json    one manifest per path listed in pack.json
 *   sources/<slug>.js         sandbox source for each code primitive
 *   assets/<file>             vendored images named by execution.files
 *
 * Packs ship code primitives only. Recipe and native primitives run compiled
 * materialisers and renderers, so they stay in the app build. Code sources are
 * keyed by `execution.entry`, so each pack primitive must use
 * `code/<packId>/<slug>/<version>`. That suffix lets two installed versions
 * coexist without overwriting each other's source.
 *
 * Everything here is pure. The main process reads the folder and persists it,
 * and the renderer receives the validated result over IPC.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { z } from 'zod';
import {
  registerCodePrimitiveSource,
  unregisterCodePrimitiveSource,
} from './code/sources';
import { validatePrimitiveForPublish } from './qa';
import {
  validatePrimitiveManifest,
  type PrimitiveManifest,
  type PrimitivePack,
} from './manifest';
import { setInstalledPrimitivePacks } from './registry';

export const PACK_SCHEMA_VERSION = 1;
export const PACK_ID_PATTERN = /^[a-z0-9][a-z0-9.-]*$/;
export const PACK_MANIFEST_PATH = /^primitives\/[a-z0-9][a-z0-9-]*\.json$/;
export const PACK_ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
const PRIMITIVE_ID_PARTS = /^([a-z0-9][a-z0-9.-]*)\/([a-z0-9][a-z0-9-]*)$/;
const IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);/i;
const MAX_VENDORED_DATA_URL_LENGTH = 8_000_000;
const MAX_VENDORED_FILES = 12;

export const primitivePackFileSchema = z.object({
  schemaVersion: z.literal(PACK_SCHEMA_VERSION),
  id: z
    .string()
    .regex(
      PACK_ID_PATTERN,
      'Pack ids are lowercase and dotted, e.g. "acme.demo"',
    ),
  name: z.string().min(1),
  version: z
    .string()
    .regex(SEMVER_PATTERN, 'Pack versions must be semver (x.y.z)'),
  author: z.string().optional(),
  license: z.string().min(1, 'Every pack needs a license'),
  primitives: z
    .array(
      z
        .string()
        .regex(
          PACK_MANIFEST_PATH,
          'Primitive files live at primitives/<slug>.json',
        ),
    )
    .min(1),
});

/** Files read from a pack folder, keyed by their path relative to the folder. */
export interface PrimitivePackBundle {
  pack: unknown;
  manifests: Record<string, unknown>;
  sources: Record<string, string>;
  /** Vendored images as `data:` URLs, keyed by `assets/<name>`. */
  assets: Record<string, string>;
  /** Problems found while reading (bad JSON, unsupported asset type). */
  readErrors?: string[];
}

export interface InstalledCodeSource {
  entry: string;
  source: string;
  files: Record<string, string>;
}

/** A validated pack ready to activate in a registry. Serialisable over IPC. */
export interface InstalledPrimitivePack {
  pack: PrimitivePack;
  codeSources: InstalledCodeSource[];
}

export type PrimitivePackValidation =
  | { ok: true; installed: InstalledPrimitivePack; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

export type PrimitivePackStatus = 'builtin' | 'active' | 'disabled' | 'error';

export interface PrimitivePackSummary {
  packId: string;
  version: string;
  name: string;
  author: string | null;
  license: string | null;
  source: 'builtin' | 'installed';
  status: PrimitivePackStatus;
  enabled: boolean;
  error: string | null;
  primitiveCount: number;
}

export type PrimitivePackInstallRecord =
  | { status: 'installed'; pack: PrimitivePackSummary; warnings: string[] }
  | { status: 'rejected'; errors: string[]; warnings: string[] };

export type PrimitivePackInstallOutcome =
  { status: 'cancelled' } | PrimitivePackInstallRecord;

/** Slug (the part after `/`) of a namespaced primitive id, or undefined when malformed. */
export function primitiveSlug(id: string): string | undefined {
  return PRIMITIVE_ID_PARTS.exec(id)?.[2];
}

/** Sandbox source location for a code primitive slug inside a pack folder. */
export function codeSourcePath(slug: string): string {
  return `sources/${slug}.js`;
}

/** Validate a pack folder's contents against the manifest contract and QA gate. */
export function validatePrimitivePackBundle(
  bundle: PrimitivePackBundle,
  options: { reservedPackIds?: readonly string[] } = {},
): PrimitivePackValidation {
  const errors: string[] = [...(bundle.readErrors ?? [])];
  const warnings: string[] = [];

  const parsedPack = primitivePackFileSchema.safeParse(bundle.pack);
  if (!parsedPack.success) {
    const issues = parsedPack.error.issues.map(
      (issue) => `${issue.path.join('.') || 'pack.json'}: ${issue.message}`,
    );
    return { ok: false, errors: [...errors, ...issues], warnings };
  }

  const packFile = parsedPack.data;
  if (options.reservedPackIds?.includes(packFile.id)) {
    errors.push(`pack.json: "${packFile.id}" is reserved for a built-in pack`);
  }

  const seenPaths = new Set<string>();
  const seenIds = new Set<string>();
  const primitives: PrimitiveManifest[] = [];
  const codeSources: InstalledCodeSource[] = [];

  for (const manifestPath of packFile.primitives) {
    if (seenPaths.has(manifestPath)) {
      errors.push(`${manifestPath}: listed more than once in pack.json`);
      continue;
    }
    seenPaths.add(manifestPath);

    const raw = bundle.manifests[manifestPath];
    if (raw === undefined) {
      errors.push(`${manifestPath}: listed in pack.json but not found`);
      continue;
    }
    const checked = validatePrimitiveManifest(raw);
    if (!checked.success) {
      errors.push(
        ...checked.errors.map((message) => `${manifestPath}: ${message}`),
      );
      continue;
    }

    const manifest = checked.manifest;
    const label = `${manifestPath} (${manifest.id})`;
    if (!manifest.id.startsWith(`${packFile.id}/`)) {
      errors.push(`${label}: primitive ids must start with "${packFile.id}/"`);
    }
    if (seenIds.has(manifest.id)) {
      errors.push(`${label}: duplicate primitive id`);
    }
    seenIds.add(manifest.id);

    if (manifest.kind !== 'code') {
      errors.push(
        `${label}: packs may only ship code primitives; "${manifest.kind}" primitives are compiled into the app`,
      );
      continue;
    }

    const slug = primitiveSlug(manifest.id) ?? '';
    const entry = `code/${packFile.id}/${slug}/${manifest.version}`;
    if (manifest.execution.entry !== entry) {
      errors.push(`${label}: execution.entry must be "${entry}"`);
    }

    const sourcePath = codeSourcePath(slug);
    const source = bundle.sources[sourcePath];
    for (const issue of validatePrimitiveForPublish(manifest, source).issues) {
      const location = issue.line ? `${sourcePath}:${issue.line}` : sourcePath;
      const message = `${label}: ${location} [${issue.code}] ${issue.message}`;
      if (issue.severity === 'error') errors.push(message);
      else warnings.push(message);
    }

    const files = collectVendoredFiles(manifest, bundle.assets, label, errors);
    primitives.push(manifest);
    codeSources.push({ entry, source: source ?? '', files });
  }

  if (errors.length > 0) return { ok: false, errors, warnings };

  return {
    ok: true,
    warnings,
    installed: {
      pack: {
        id: packFile.id,
        name: packFile.name,
        version: packFile.version,
        author: packFile.author,
        license: packFile.license,
        primitives,
      },
      codeSources,
    },
  };
}

function collectVendoredFiles(
  manifest: PrimitiveManifest,
  assets: Record<string, string>,
  label: string,
  errors: string[],
): Record<string, string> {
  const files: Record<string, string> = {};
  const names = manifest.execution.files ?? [];
  if (names.length > MAX_VENDORED_FILES) {
    errors.push(
      `${label}: at most ${MAX_VENDORED_FILES} vendored files are allowed`,
    );
  }
  for (const name of names) {
    if (!PACK_ASSET_NAME.test(name)) {
      errors.push(`${label}: vendored file "${name}" has an invalid name`);
      continue;
    }
    const dataUrl = assets[`assets/${name}`];
    if (!dataUrl) {
      errors.push(`${label}: vendored file "${name}" is missing from assets/`);
      continue;
    }
    if (
      !IMAGE_DATA_URL.test(dataUrl) ||
      dataUrl.length > MAX_VENDORED_DATA_URL_LENGTH
    ) {
      errors.push(
        `${label}: vendored file "${name}" must be an image under 8 MB`,
      );
      continue;
    }
    files[name] = dataUrl;
  }
  return files;
}

const activeCodeEntries = new Set<string>();

/**
 * Replace the installed-pack layer in this process: sandbox sources are swapped
 * and the shared registry is rebuilt. Passing `[]` removes every installed pack.
 */
export function applyInstalledPrimitivePacks(
  installed: readonly InstalledPrimitivePack[],
): void {
  for (const entry of activeCodeEntries) {
    unregisterCodePrimitiveSource(entry);
  }
  activeCodeEntries.clear();

  for (const item of installed) {
    for (const code of item.codeSources) {
      registerCodePrimitiveSource(code.entry, code.source, code.files);
      activeCodeEntries.add(code.entry);
    }
  }
  setInstalledPrimitivePacks(installed.map((item) => item.pack));
}
