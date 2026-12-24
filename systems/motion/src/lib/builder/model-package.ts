/**
 * lib/builder/model-package.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Model Builder → Motion hand-off.
 *
 * A builder session tags the model assets it produces with a small metadata
 * record. The preview document is only a viewer; this module derives the
 * importable package from it and builds the ordinary Motion ops that add the
 * package to the user's project as:
 *
 *   scene.group (package root)
 *     scene.group (collection)
 *       model.gltf
 *     scene.group (collection)
 *       model.gltf
 *
 * Import is deliberately an op batch, not a document replacement. Re-importing
 * the same package updates the existing root group in place.
 */

import { createMotionId } from '../motion/ids';
import type { MotionOpRequest } from '../motion/ops';
import type {
  MotionAsset,
  MotionDocument,
  MotionNode,
  MotionNodeTransform,
} from '../motion/types';
import type { BuilderModeId } from '@qeda/ipc-contracts';

export const BUILDER_PACKAGE_METADATA_KEY = 'builderPackage';

export interface BuilderPackageMetadata {
  packageId: string;
  name: string;
  mode: BuilderModeId;
  collection: string;
  createdAt?: string;
}

export interface BuilderPackageCollection {
  asset: MotionAsset;
  nodeId: string;
  name: string;
  transform: MotionNodeTransform;
  nodeProps: Record<string, unknown>;
}

export interface BuilderPackage {
  packageId: string;
  name: string;
  mode: BuilderModeId;
  collections: BuilderPackageCollection[];
  /** Earliest asset creation timestamp in the package, for ordering. */
  createdAt: string;
}

export interface BuilderPackageImportOptions {
  /** Stable id for a new root group. Ignored when the package already exists. */
  rootNodeId?: string;
  targetParentId?: string | null;
  transform?: Partial<MotionNodeTransform>;
}

export interface BuilderPackageImportPlan {
  rootNodeId: string;
  packageId: string;
  created: boolean;
  ops: MotionOpRequest[];
}

function activeNodes(doc: MotionDocument): MotionNode[] {
  return (
    doc.scenes.find((scene) => scene.id === doc.activeSceneId)?.nodes ??
    doc.scene.nodes
  );
}

/** Read the builder metadata from an asset, tolerating legacy/partial records. */
export function readBuilderPackageMetadata(
  asset: MotionAsset | undefined,
): BuilderPackageMetadata | null {
  if (!asset || asset.kind !== 'model') return null;
  const raw = asset.metadata?.[BUILDER_PACKAGE_METADATA_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const packageId =
    typeof record.packageId === 'string' ? record.packageId.trim() : '';
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const collection =
    typeof record.collection === 'string' ? record.collection.trim() : '';
  const mode =
    record.mode === 'architect' || record.mode === 'hard-surface'
      ? record.mode
      : null;
  if (!packageId || !name || !collection || !mode) return null;
  return {
    packageId,
    name,
    mode,
    collection,
    createdAt:
      typeof record.createdAt === 'string' ? record.createdAt : undefined,
  };
}

/**
 * Collect every package represented by model nodes in the active scene.
 * Packages are keyed by id; collection order follows node order.
 */
export function collectBuilderPackages(doc: MotionDocument): BuilderPackage[] {
  const assets = new Map(doc.assets.map((asset) => [asset.id, asset]));
  const packages = new Map<string, BuilderPackage>();

  for (const node of activeNodes(doc)) {
    if (node.type !== 'model.gltf') continue;
    const assetId = typeof node.props.assetId === 'string' ? node.props.assetId : '';
    const asset = assets.get(assetId);
    const meta = readBuilderPackageMetadata(asset);
    if (!asset || !meta) continue;

    let pkg = packages.get(meta.packageId);
    if (!pkg) {
      pkg = {
        packageId: meta.packageId,
        name: meta.name,
        mode: meta.mode,
        collections: [],
        createdAt: meta.createdAt ?? asset.createdAt,
      };
      packages.set(meta.packageId, pkg);
    }
    if (asset.createdAt < pkg.createdAt) pkg.createdAt = asset.createdAt;

    // A collection is a model node. If several nodes reference one asset, the
    // first one wins — duplicate nodes are outside the builder contract.
    if (pkg.collections.some((collection) => collection.asset.id === asset.id)) {
      continue;
    }
    pkg.collections.push({
      asset,
      nodeId: node.id,
      name: meta.collection || node.name,
      transform: node.transform,
      nodeProps: node.props,
    });
  }

  return [...packages.values()].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
}

/** The most recently produced package in this preview document. */
export function collectLatestBuilderPackage(
  doc: MotionDocument,
): BuilderPackage | null {
  const packages = collectBuilderPackages(doc);
  return packages[packages.length - 1] ?? null;
}

function assetAddOp(asset: MotionAsset, id: string): MotionOpRequest {
  return {
    op: 'asset.add',
    id,
    name: asset.name,
    kind: 'model',
    mimeType: asset.mimeType,
    path: asset.path,
    hash: asset.hash,
    byteSize: asset.byteSize,
    ...(asset.width ? { width: asset.width } : {}),
    ...(asset.height ? { height: asset.height } : {}),
    ...(asset.sourceName ? { sourceName: asset.sourceName } : {}),
    createdAt: asset.createdAt,
    ...(asset.metadata ? { metadata: asset.metadata } : {}),
  } as MotionOpRequest;
}

/**
 * Resolve the asset descriptor to use in the target document.
 *
 * Same id + same hash → reuse the existing descriptor. Everything else gets a
 * fresh id so a re-import cannot point at stale bytes; the loader keys off the
 * asset URL, so new ids are what make edited GLBs actually appear.
 */
function resolveAsset(
  doc: MotionDocument,
  asset: MotionAsset,
): { id: string; add: boolean } {
  const existing = doc.assets.find((candidate) => candidate.id === asset.id);
  if (!existing) return { id: asset.id, add: true };
  if (existing.hash === asset.hash) return { id: existing.id, add: false };
  return { id: createMotionId('asset'), add: true };
}

function collectionTransform(
  transform: MotionNodeTransform,
): Partial<MotionNodeTransform> | undefined {
  const isIdentity =
    transform.position.every((value) => value === 0) &&
    transform.rotation.every((value) => value === 0) &&
    transform.scale.every((value) => value === 1);
  return isIdentity ? undefined : transform;
}

/**
 * Build the ops that import a package into the target document.
 *
 * When a root group with the same `builderPackageId` already exists, its
 * descendants are replaced and the root's transform is preserved. That makes
 * repeated "Import to Motion" clicks an update instead of a duplicate.
 */
export function buildBuilderPackageImportOps(
  doc: MotionDocument,
  pkg: BuilderPackage,
  options: BuilderPackageImportOptions = {},
): BuilderPackageImportPlan {
  const nodes = activeNodes(doc);
  const existingRoot = nodes.find(
    (node) =>
      node.type === 'scene.group' &&
      node.props.builderPackageId === pkg.packageId,
  );

  if (
    !existingRoot &&
    options.rootNodeId &&
    nodes.some((node) => node.id === options.rootNodeId)
  ) {
    throw new Error(
      `Cannot import package: node "${options.rootNodeId}" already exists.`,
    );
  }

  const rootNodeId = existingRoot?.id ?? options.rootNodeId ?? createMotionId('scene');
  const ops: MotionOpRequest[] = [];

  if (existingRoot) {
    // Remove direct children (each cascades to its model node); the root stays
    // so its placement and any user transform survive the update.
    for (const child of nodes.filter((node) => node.parentId === existingRoot.id)) {
      ops.push({ op: 'scene.node.remove', nodeId: child.id } as MotionOpRequest);
    }
    ops.push({
      op: 'scene.node.update',
      nodeId: existingRoot.id,
      name: pkg.name,
      props: {
        ...existingRoot.props,
        builderPackageId: pkg.packageId,
        builderMode: pkg.mode,
        builderName: pkg.name,
      },
    } as MotionOpRequest);
  } else {
    ops.push({
      op: 'scene.node.add',
      nodeId: rootNodeId,
      type: 'scene.group',
      name: pkg.name,
      parentId: options.targetParentId ?? null,
      ...(options.transform ? { transform: options.transform } : {}),
      props: {
        opacity: 1,
        builderPackageId: pkg.packageId,
        builderMode: pkg.mode,
        builderName: pkg.name,
      },
    } as MotionOpRequest);
  }

  const usedAssetIds = new Set(doc.assets.map((asset) => asset.id));
  for (const collection of pkg.collections) {
    const resolved = resolveAsset(doc, collection.asset);
    let assetId = resolved.id;
    // Two collections must never race for the same generated id.
    if (resolved.add && usedAssetIds.has(assetId)) {
      assetId = createMotionId('asset');
    }
    if (resolved.add) {
      ops.push(assetAddOp(collection.asset, assetId));
      usedAssetIds.add(assetId);
    }

    const collectionGroupId = createMotionId('scene');
    const modelNodeId = createMotionId('scene');
    ops.push({
      op: 'scene.node.add',
      nodeId: collectionGroupId,
      type: 'scene.group',
      name: collection.name,
      parentId: rootNodeId,
      props: { opacity: 1 },
    } as MotionOpRequest);
    const props = {
      ...collection.nodeProps,
      assetId,
      missingAsset: false,
      castShadow:
        typeof collection.nodeProps.castShadow === 'boolean'
          ? collection.nodeProps.castShadow
          : true,
      receiveShadow:
        typeof collection.nodeProps.receiveShadow === 'boolean'
          ? collection.nodeProps.receiveShadow
          : true,
    };
    const transform = collectionTransform(collection.transform);
    ops.push({
      op: 'scene.node.add',
      nodeId: modelNodeId,
      type: 'model.gltf',
      name: collection.name,
      parentId: collectionGroupId,
      ...(transform ? { transform } : {}),
      props,
    } as MotionOpRequest);
  }

  return {
    rootNodeId,
    packageId: pkg.packageId,
    created: !existingRoot,
    ops,
  };
}

export interface BuilderPackageStats {
  collectionCount: number;
  triangles: number | null;
  bytes: number;
}

/** Cheap UI summary; triangle counts come from asset metadata when present. */
export function summarizeBuilderPackage(pkg: BuilderPackage): BuilderPackageStats {
  let triangles = 0;
  let trianglesKnown = true;
  let bytes = 0;
  for (const collection of pkg.collections) {
    bytes += collection.asset.byteSize;
    const stats = collection.asset.metadata?.stats;
    if (stats && typeof stats === 'object' && !Array.isArray(stats)) {
      const count = (stats as Record<string, unknown>).triangles;
      if (typeof count === 'number' && Number.isFinite(count)) {
        triangles += count;
        continue;
      }
    }
    const report = collection.asset.metadata?.report;
    if (report && typeof report === 'object' && !Array.isArray(report)) {
      const count = (report as Record<string, unknown>).tri_count;
      if (typeof count === 'number' && Number.isFinite(count)) {
        triangles += count;
        continue;
      }
    }
    trianglesKnown = false;
  }
  return {
    collectionCount: pkg.collections.length,
    triangles: trianglesKnown ? triangles : null,
    bytes,
  };
}