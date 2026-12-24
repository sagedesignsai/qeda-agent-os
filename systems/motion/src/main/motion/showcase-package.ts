/**
 * main/motion/showcase-package.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Showcase-owned snapshots of Motion projects. A pinned Motion program copies
 * the source project's asset tree into a deterministic package directory keyed
 * by source project id + revision, so Showcase playback never follows later
 * edits or relinks in the Motion authoring project.
 */

import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { MotionDocument } from '../../lib/motion/types';
import { motionProgramStorageId } from '../../lib/motion/showcase-program';
import { classifyMotionAsset } from './asset-probe.js';
import type { MotionProjectStore } from './project-store.js';

const SHOWCASE_PROGRAMS_DIRECTORY = 'showcase-programs';
const SHOWCASE_STORAGE_ID = /^scm_[A-Za-z0-9_-]{1,160}$/;

export interface PackagedMotionProject {
  document: MotionDocument;
  revision: number;
  storageId: string;
  bundledAssetCount: number;
  unresolvedAssets: string[];
}

function isSafeRelativeAssetPath(value: string): boolean {
  return (
    !value.startsWith('/') &&
    !value.includes('\\') &&
    !/^[a-z]+:/i.test(value) &&
    !value
      .split('/')
      .some((part) => !part || part === '.' || part === '..')
  );
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  );
}

function packageDirectory(motionDirectory: string, storageId: string): string {
  if (!SHOWCASE_STORAGE_ID.test(storageId)) {
    throw new Error(`Invalid Showcase Motion package id "${storageId}".`);
  }
  return path.join(motionDirectory, SHOWCASE_PROGRAMS_DIRECTORY, storageId);
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await fs.stat(target)).isDirectory();
  } catch {
    return false;
  }
}

async function isFile(target: string): Promise<boolean> {
  try {
    return (await fs.stat(target)).isFile();
  } catch {
    return false;
  }
}

async function assetIsPresent(
  packageRoot: string,
  asset: MotionDocument['assets'][number],
): Promise<boolean> {
  if (
    asset.hash === 'builtin' ||
    !asset.path ||
    !asset.path.startsWith('assets/') ||
    !isSafeRelativeAssetPath(asset.path)
  ) {
    return asset.hash === 'builtin';
  }
  const target = path.resolve(packageRoot, ...asset.path.split('/'));
  if (!isInside(packageRoot, target)) return false;
  if (asset.kind === 'image-sequence') {
    if (!(await isDirectory(target))) return false;
    if (!asset.frameCount || asset.frameCount < 1) return false;
    const extension =
      path.extname(asset.sourceName ?? '') || path.extname(asset.path);
    return isFile(
      path.join(
        target,
        `frame-${String(1).padStart(6, '0')}${extension}`,
      ),
    );
  }
  return isFile(target);
}

/**
 * Copy a Motion project's asset tree into a Showcase-owned package and return
 * the immutable source document plus packaging diagnostics. The returned
 * document keeps the source project id; `motionProgramDocumentForStorage`
 * rewrites the bundle id when the program snapshot is pinned.
 */
export async function packageMotionProjectForShowcase(
  projectStore: Pick<
    MotionProjectStore,
    'motionDirectory' | 'openProject' | 'getProjectDirectory'
  >,
  projectId: string,
): Promise<PackagedMotionProject> {
  const opened = await projectStore.openProject(projectId);
  const revision = opened.document.revision;
  const storageId = motionProgramStorageId(projectId, revision);
  const root = path.join(
    projectStore.motionDirectory,
    SHOWCASE_PROGRAMS_DIRECTORY,
  );
  const destination = packageDirectory(projectStore.motionDirectory, storageId);
  const temporary = path.join(
    root,
    `.${storageId}-${randomBytes(4).toString('hex')}`,
  );
  await fs.mkdir(temporary, { recursive: true });
  try {
    const sourceAssets = path.join(
      projectStore.getProjectDirectory(projectId),
      'assets',
    );
    if (await isDirectory(sourceAssets)) {
      const entries = await fs.readdir(sourceAssets, { withFileTypes: true });
      const destinationAssets = path.join(temporary, 'assets');
      await fs.mkdir(destinationAssets, { recursive: true });
      for (const entry of entries) {
        await fs.cp(
          path.join(sourceAssets, entry.name),
          path.join(destinationAssets, entry.name),
          { recursive: true },
        );
      }
    }

    const unresolvedAssets: string[] = [];
    let bundledAssetCount = 0;
    for (const asset of opened.document.assets) {
      if (asset.hash === 'builtin') continue;
      if (await assetIsPresent(temporary, asset)) {
        bundledAssetCount += 1;
      } else {
        unresolvedAssets.push(asset.name || asset.id);
      }
    }

    const packagedDocument: MotionDocument = {
      ...opened.document,
      meta: { ...opened.document.meta, id: storageId },
    };
    await fs.writeFile(
      path.join(temporary, 'document.json'),
      `${JSON.stringify(packagedDocument, null, 2)}\n`,
      'utf8',
    );
    await fs.rm(destination, { recursive: true, force: true });
    await fs.rename(temporary, destination);
    return {
      document: opened.document,
      revision,
      storageId,
      bundledAssetCount,
      unresolvedAssets,
    };
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

async function readPackagedDocument(
  packageRoot: string,
): Promise<MotionDocument | null> {
  try {
    const raw = await fs.readFile(path.join(packageRoot, 'document.json'), 'utf8');
    const parsed = JSON.parse(raw) as MotionDocument;
    if (!Array.isArray(parsed.assets)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface ResolvedShowcaseMotionAsset {
  path: string;
  mimeType: string;
  hash?: string;
}

export async function resolveShowcaseMotionAsset(
  motionDirectory: string,
  storageId: string,
  assetId: string,
): Promise<ResolvedShowcaseMotionAsset | null> {
  let packageRoot: string;
  try {
    packageRoot = packageDirectory(motionDirectory, storageId);
  } catch {
    return null;
  }
  const document = await readPackagedDocument(packageRoot);
  const asset = document?.assets.find((candidate) => candidate.id === assetId);
  if (
    !asset ||
    asset.kind === 'image-sequence' ||
    asset.hash === 'builtin' ||
    !asset.path ||
    !asset.path.startsWith('assets/') ||
    !isSafeRelativeAssetPath(asset.path)
  ) {
    return null;
  }
  try {
    const root = await fs.realpath(packageRoot);
    const requested = path.resolve(root, ...asset.path.split('/'));
    if (!isInside(root, requested)) return null;
    const resolved = await fs.realpath(requested);
    if (!isInside(root, resolved) || !(await isFile(resolved))) return null;
    return { path: resolved, mimeType: asset.mimeType, hash: asset.hash };
  } catch {
    return null;
  }
}

export async function resolveShowcaseMotionAssetFrame(
  motionDirectory: string,
  storageId: string,
  assetId: string,
  frameIndex: number,
): Promise<ResolvedShowcaseMotionAsset | null> {
  if (!Number.isInteger(frameIndex) || frameIndex < 0) return null;
  let packageRoot: string;
  try {
    packageRoot = packageDirectory(motionDirectory, storageId);
  } catch {
    return null;
  }
  const document = await readPackagedDocument(packageRoot);
  const asset = document?.assets.find((candidate) => candidate.id === assetId);
  if (
    !asset ||
    asset.kind !== 'image-sequence' ||
    !asset.frameCount ||
    frameIndex >= asset.frameCount ||
    !asset.path ||
    !isSafeRelativeAssetPath(asset.path)
  ) {
    return null;
  }
  try {
    const root = await fs.realpath(packageRoot);
    const directory = path.resolve(root, ...asset.path.split('/'));
    if (!isInside(root, directory)) return null;
    const extension =
      path.extname(asset.sourceName ?? '') || path.extname(asset.path);
    const requested = path.resolve(
      directory,
      `frame-${String(frameIndex + 1).padStart(6, '0')}${extension}`,
    );
    if (!isInside(root, requested)) return null;
    const resolved = await fs.realpath(requested);
    if (!isInside(root, resolved) || !(await isFile(resolved))) return null;
    return { path: resolved, mimeType: asset.mimeType, hash: asset.hash };
  } catch {
    return null;
  }
}

export async function resolveShowcaseMotionAssetFile(
  motionDirectory: string,
  storageId: string,
  assetId: string,
  relativePath: string,
): Promise<ResolvedShowcaseMotionAsset | null> {
  if (!isSafeRelativeAssetPath(relativePath)) return null;
  let packageRoot: string;
  try {
    packageRoot = packageDirectory(motionDirectory, storageId);
  } catch {
    return null;
  }
  const document = await readPackagedDocument(packageRoot);
  const asset = document?.assets.find((candidate) => candidate.id === assetId);
  if (
    !asset ||
    asset.kind !== 'model' ||
    asset.hash === 'builtin' ||
    !asset.path ||
    !asset.path.startsWith('assets/') ||
    !isSafeRelativeAssetPath(asset.path)
  ) {
    return null;
  }
  try {
    const root = await fs.realpath(packageRoot);
    const modelPath = path.resolve(root, ...asset.path.split('/'));
    if (!isInside(root, modelPath)) return null;
    const modelDirectory = await fs.realpath(path.dirname(modelPath));
    if (!isInside(root, modelDirectory)) return null;
    const requested = path.resolve(modelDirectory, ...relativePath.split('/'));
    const resolved = await fs.realpath(requested);
    if (!isInside(modelDirectory, resolved) || !(await isFile(resolved))) {
      return null;
    }
    const mimeType =
      classifyMotionAsset(resolved)?.mimeType ?? 'application/octet-stream';
    return { path: resolved, mimeType, hash: asset.hash };
  } catch {
    return null;
  }
}

export async function resolveShowcaseMotionMedia(
  motionDirectory: string,
  segments: string[],
): Promise<ResolvedShowcaseMotionAsset | null> {
  if (segments.length === 2) {
    return resolveShowcaseMotionAsset(
      motionDirectory,
      segments[0],
      segments[1],
    );
  }
  if (segments.length === 3 && /^\d+$/.test(segments[2])) {
    return resolveShowcaseMotionAssetFrame(
      motionDirectory,
      segments[0],
      segments[1],
      Number(segments[2]),
    );
  }
  if (segments.length > 2) {
    return resolveShowcaseMotionAssetFile(
      motionDirectory,
      segments[0],
      segments[1],
      segments.slice(2).join('/'),
    );
  }
  return null;
}

async function resolveForkAssetSourceRoot(
  projectStore: Pick<
    MotionProjectStore,
    'motionDirectory' | 'getProjectDirectory'
  >,
  document: MotionDocument,
): Promise<string> {
  const sourceId = document.meta.id;
  if (typeof sourceId === 'string' && sourceId.startsWith('scm_')) {
    const sourcePackage = packageDirectory(
      projectStore.motionDirectory,
      sourceId,
    );
    if (await isDirectory(sourcePackage)) return sourcePackage;
    throw new Error(
      'The pinned Motion program package is missing and cannot be forked.',
    );
  }

  // Older Showcase clips embedded the source document directly (its meta.id is
  // still the authoring project id). Prefer a matching pinned package when one
  // exists; otherwise fall back to the authoring project's asset tree.
  if (
    typeof sourceId === 'string' &&
    /^prj_[A-Za-z0-9_-]+$/.test(sourceId)
  ) {
    try {
      const pinnedPackage = packageDirectory(
        projectStore.motionDirectory,
        motionProgramStorageId(sourceId, document.revision),
      );
      if (await isDirectory(pinnedPackage)) return pinnedPackage;
    } catch {
      // Fall through to the authoring project bundle.
    }
    const sourceProject = projectStore.getProjectDirectory(sourceId);
    if (await isDirectory(sourceProject)) return sourceProject;
    throw new Error(
      'The Motion source project for this pinned program is missing and cannot be forked.',
    );
  }

  throw new Error(
    'This Motion program has no source package or project to fork.',
  );
}

/**
 * Fork a pinned Motion program into a new editable Motion project. The new
 * project receives its own copy of the packaged assets, starts at revision 1,
 * and is immediately packaged for Showcase so the forked clip's media URLs
 * resolve against its own immutable bundle.
 */
export async function forkMotionProgramForShowcase(
  projectStore: Pick<
    MotionProjectStore,
    | 'motionDirectory'
    | 'createProject'
    | 'openProject'
    | 'saveProject'
    | 'getProjectDirectory'
    | 'deleteProject'
  >,
  input: { document: MotionDocument; name: string; now?: string },
): Promise<{
  projectId: string;
  path: string;
  document: MotionDocument;
  revision: number;
  storageId: string;
  unresolvedAssets: string[];
}> {
  const sourceRoot = await resolveForkAssetSourceRoot(
    projectStore,
    input.document,
  );
  const created = await projectStore.createProject({
    name: input.name,
    document: input.document,
  });
  let forkedStorageId: string | null = null;
  try {
    const destinationRoot = projectStore.getProjectDirectory(created.id);
    const destinationAssets = path.join(destinationRoot, 'assets');
    await fs.mkdir(destinationAssets, { recursive: true });
    const sourceAssets = path.join(sourceRoot, 'assets');
    if (await isDirectory(sourceAssets)) {
      for (const entry of await fs.readdir(sourceAssets)) {
        await fs.cp(
          path.join(sourceAssets, entry),
          path.join(destinationAssets, entry),
          { recursive: true },
        );
      }
    }
    const now = input.now ?? new Date().toISOString();
    const forked: MotionDocument = {
      ...input.document,
      revision: 1,
      meta: {
        ...input.document.meta,
        id: created.id,
        name: input.name,
        updatedAt: now,
      },
    };
    await projectStore.saveProject(created.id, forked, {
      expectedRevision: 0,
      forceBackup: true,
    });
    const packaged = await packageMotionProjectForShowcase(
      projectStore,
      created.id,
    );
    forkedStorageId = packaged.storageId;
    return {
      projectId: created.id,
      path: destinationRoot,
      document: forked,
      revision: forked.revision,
      storageId: packaged.storageId,
      unresolvedAssets: packaged.unresolvedAssets,
    };
  } catch (error) {
    if (forkedStorageId) {
      await fs
        .rm(packageDirectory(projectStore.motionDirectory, forkedStorageId), {
          recursive: true,
          force: true,
        })
        .catch(() => undefined);
    }
    await projectStore
      .deleteProject(created.id, (projectPath) =>
        fs.rm(projectPath, { recursive: true, force: true }),
      )
      .catch(() => undefined);
    throw error;
  }
}
