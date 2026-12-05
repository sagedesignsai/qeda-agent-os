/**
 * lib/studio/primitives/registry.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The single shelf every consumer reads: the content dock, the inspector and the
 * agent composer.
 *
 * Sources, in precedence order when two sources ship the same version:
 *   project-local → installed pack → builtin.
 * Without a version, lookups return the highest semver, with source precedence
 * breaking ties.
 *
 * A placed primitive pins its own version in `payload.primitive.primitiveVersion`.
 * Use `resolvePinned` for that pin: it reports whether the pinned version is
 * installed, or whether only a different version remains.
 *
 * The registry is pure data + pure lookups; it never touches the filesystem.
 * Pack installation (phase 6) feeds it validated packs.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { BUILTIN_PACKS } from './builtin-pack';
import {
  comparePrimitiveVersions,
  parsePrimitiveManifest,
  type PrimitiveCategory,
  type PrimitiveKind,
  type PrimitiveManifest,
  type PrimitivePack,
  type PrimitiveRegistryEntry,
  type PrimitiveSource,
} from './manifest';

const SOURCE_RANK: Record<PrimitiveSource, number> = {
  project: 3,
  pack: 2,
  builtin: 1,
};

export interface PrimitiveFilter {
  query?: string;
  category?: PrimitiveCategory | PrimitiveCategory[];
  kind?: PrimitiveKind;
  tags?: string[];
  aspect?: string;
  /** Restrict to one pack id. */
  packId?: string;
  /** Only primitives that consume a media asset. */
  requiresMedia?: boolean;
}

/** What the composer knows about the project it is choosing content for. */
export interface PrimitiveSelectionContext {
  aspectRatio?: string;
  durationMs?: number;
  hasRecording?: boolean;
  hasAudio?: boolean;
  transcript?: string;
  /** Free-form intent, e.g. "explain the onboarding step". */
  intent?: string;
  tags?: string[];
}

export interface PrimitiveRecommendation {
  entry: PrimitiveRegistryEntry;
  score: number;
  reasons: string[];
}

export interface PrimitiveRegistrySources {
  builtin?: PrimitivePack[];
  packs?: PrimitivePack[];
  project?: PrimitiveManifest[];
}

/**
 * Outcome of resolving a placed clip's pinned primitive.
 *   exact    — the pinned version is installed.
 *   fallback — the pin is gone but another version is installed; render with it,
 *              but do not persist edits against it.
 *   missing  — no version of this primitive is installed.
 */
export type PrimitiveResolution =
  | { status: 'exact'; manifest: PrimitiveManifest }
  | {
      status: 'fallback';
      manifest: PrimitiveManifest;
      requestedVersion: string;
    }
  | { status: 'missing'; requestedVersion: string };

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function entryFor(
  manifest: PrimitiveManifest,
  packId: string,
  source: PrimitiveSource,
): PrimitiveRegistryEntry {
  return { manifest, packId, source };
}

/** Orders entries by version, then by source precedence. Greater wins. */
function compareEntries(
  a: PrimitiveRegistryEntry,
  b: PrimitiveRegistryEntry,
): number {
  const byVersion = comparePrimitiveVersions(
    a.manifest.version,
    b.manifest.version,
  );
  if (byVersion !== 0) return byVersion;
  return SOURCE_RANK[a.source] - SOURCE_RANK[b.source];
}

export class PrimitiveRegistry {
  private readonly entries: PrimitiveRegistryEntry[];
  private readonly packs: PrimitivePack[];

  constructor(sources: PrimitiveRegistrySources = {}) {
    const builtin = sources.builtin ?? [];
    const packs = sources.packs ?? [];
    const project = sources.project ?? [];

    const built: PrimitiveRegistryEntry[] = [];
    for (const pack of builtin) {
      for (const manifest of pack.primitives) {
        built.push(entryFor(manifest, pack.id, 'builtin'));
      }
    }
    for (const pack of packs) {
      for (const manifest of pack.primitives) {
        built.push(entryFor(manifest, pack.id, 'pack'));
      }
    }
    for (const raw of project) {
      const manifest = parsePrimitiveManifest(raw);
      built.push(entryFor(manifest, 'project', 'project'));
    }

    this.entries = built;
    this.packs = [
      ...builtin.map((pack) => ({ ...pack, primitives: [...pack.primitives] })),
      ...packs.map((pack) => ({ ...pack, primitives: [...pack.primitives] })),
    ];
  }

  /** All packs the registry knows about (builtin and installed). */
  listPacks(): PrimitivePack[] {
    return this.packs;
  }

  /**
   * Resolve one primitive. Without `version` this returns the highest version,
   * with source precedence breaking ties.
   */
  get(id: string, version?: string): PrimitiveManifest | undefined {
    return this.getEntry(id, version)?.manifest;
  }

  getEntry(id: string, version?: string): PrimitiveRegistryEntry | undefined {
    let best: PrimitiveRegistryEntry | undefined;
    for (const entry of this.entries) {
      if (entry.manifest.id !== id) continue;
      if (version && entry.manifest.version !== version) continue;
      if (!best || compareEntries(entry, best) >= 0) best = entry;
    }
    return best;
  }

  /** Resolve the version a placed clip pinned, degrading to the newest installed one when needed. */
  resolvePinned(id: string, version: string): PrimitiveResolution {
    const exact = this.get(id, version);
    if (exact) return { status: 'exact', manifest: exact };
    const newest = this.get(id);
    if (newest) {
      return {
        status: 'fallback',
        manifest: newest,
        requestedVersion: version,
      };
    }
    return { status: 'missing', requestedVersion: version };
  }

  has(id: string, version?: string): boolean {
    return this.get(id, version) !== undefined;
  }

  /** Every primitive, one row per id, at its resolved version. */
  list(filter: PrimitiveFilter = {}): PrimitiveManifest[] {
    return this.resolveEntries(filter).map((entry) => entry.manifest);
  }

  /** Resolved entries, useful when the caller needs pack/source metadata. */
  resolveEntries(filter: PrimitiveFilter = {}): PrimitiveRegistryEntry[] {
    const byId = new Map<string, PrimitiveRegistryEntry>();
    for (const entry of this.entries) {
      if (!matchesFilter(entry, filter)) continue;
      const current = byId.get(entry.manifest.id);
      if (!current || compareEntries(entry, current) > 0) {
        byId.set(entry.manifest.id, entry);
      }
    }
    return [...byId.values()].sort((a, b) => {
      const byCategory = a.manifest.category.localeCompare(b.manifest.category);
      if (byCategory !== 0) return byCategory;
      return a.manifest.title.localeCompare(b.manifest.title);
    });
  }

  /** Free-text search over title, description, tags, useWhen and category. */
  search(query: string): PrimitiveManifest[] {
    return this.list({ query });
  }

  /** Ranked selection for the composer — deterministic, explainable scores. */
  suggest(
    context: PrimitiveSelectionContext,
    limit = 8,
  ): PrimitiveRecommendation[] {
    const intentText = normalize(
      `${context.intent ?? ''} ${(context.tags ?? []).join(' ')} ${context.transcript ?? ''}`,
    );
    const intentWords = new Set(
      intentText.split(' ').filter((word) => word.length > 2),
    );

    const recommendations = this.resolveEntries().map((entry) => {
      const manifest = entry.manifest;
      const reasons: string[] = [];
      let score = 0;

      if (
        context.aspectRatio &&
        (manifest.aspects as readonly string[] | undefined)?.includes(
          context.aspectRatio,
        )
      ) {
        score += 2;
        reasons.push(`supports ${context.aspectRatio}`);
      }
      if (context.hasRecording && manifest.capabilities?.media) {
        score += 2;
        reasons.push('uses the recording');
      }
      if (context.hasAudio && manifest.capabilities?.audio) {
        score += 1;
        reasons.push('uses the audio track');
      }
      if (context.hasRecording && manifest.capabilities?.recordingAware) {
        score += 2;
        reasons.push('adapts to the capture');
      }
      if (
        context.durationMs !== undefined &&
        manifest.durationMs <= context.durationMs
      ) {
        score += 1;
      }

      const haystack = normalize(
        `${manifest.title} ${manifest.description} ${manifest.tags.join(' ')} ${manifest.useWhen} ${manifest.category}`,
      );
      let intentHits = 0;
      for (const word of intentWords) {
        if (haystack.includes(word)) intentHits += 1;
      }
      if (intentHits > 0) {
        score += Math.min(6, intentHits * 2);
        reasons.push(
          `matches intent (${intentHits} term${intentHits === 1 ? '' : 's'})`,
        );
      }

      return { entry, score, reasons };
    });

    return recommendations
      .filter((recommendation) => recommendation.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.entry.manifest.title.localeCompare(b.entry.manifest.title);
      })
      .slice(0, limit);
  }

  /** Category counts for the content dock's filter chips. */
  categories(): Array<{ category: PrimitiveCategory; count: number }> {
    const counts = new Map<PrimitiveCategory, number>();
    for (const manifest of this.list()) {
      counts.set(manifest.category, (counts.get(manifest.category) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);
  }
}

function matchesFilter(
  entry: PrimitiveRegistryEntry,
  filter: PrimitiveFilter,
): boolean {
  const { manifest } = entry;
  if (filter.packId && entry.packId !== filter.packId) return false;
  if (filter.kind && manifest.kind !== filter.kind) return false;
  if (filter.aspect) {
    const aspects = (manifest.aspects ?? []) as readonly string[];
    if (!aspects.includes(filter.aspect)) return false;
  }
  if (filter.requiresMedia && !manifest.capabilities?.media) return false;
  if (filter.category) {
    const categories = Array.isArray(filter.category)
      ? filter.category
      : [filter.category];
    if (!categories.includes(manifest.category)) return false;
  }
  if (filter.tags && filter.tags.length > 0) {
    const tagSet = new Set(manifest.tags.map((tag) => normalize(tag)));
    if (!filter.tags.every((tag) => tagSet.has(normalize(tag)))) return false;
  }
  if (filter.query) {
    const query = normalize(filter.query);
    if (!query) return true;
    const haystack = normalize(
      `${manifest.title} ${manifest.description} ${manifest.tags.join(' ')} ${manifest.useWhen} ${manifest.avoidWhen} ${manifest.category} ${manifest.id}`,
    );
    if (!query.split(' ').every((word) => haystack.includes(word)))
      return false;
  }
  return true;
}

export function createPrimitiveRegistry(
  sources: PrimitiveRegistrySources = { builtin: BUILTIN_PACKS },
): PrimitiveRegistry {
  return new PrimitiveRegistry(sources);
}

let defaultRegistry: PrimitiveRegistry | null = null;
let installedPacks: PrimitivePack[] = [];
const registryListeners = new Set<() => void>();

/** Process-wide registry: compiled-in packs plus the currently enabled installed packs. */
export function getPrimitiveRegistry(): PrimitiveRegistry {
  if (!defaultRegistry) {
    defaultRegistry = createPrimitiveRegistry({
      builtin: BUILTIN_PACKS,
      packs: installedPacks,
    });
  }
  return defaultRegistry;
}

/** Replace the installed-pack layer and notify subscribers. */
export function setInstalledPrimitivePacks(
  packs: readonly PrimitivePack[],
): void {
  installedPacks = [...packs];
  defaultRegistry = createPrimitiveRegistry({
    builtin: BUILTIN_PACKS,
    packs: installedPacks,
  });
  registryListeners.forEach((listener) => listener());
}

/** Subscribe to registry replacements (used by `useSyncExternalStore`). */
export function subscribePrimitiveRegistry(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => {
    registryListeners.delete(listener);
  };
}
