/**
 * @jest-environment node
 *
 * __tests__/motion-showcase-package.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Motion stays the authoring source; Showcase pins an immutable package copy of
 * one revision's document and assets.
 */

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createBlankMotionDocument } from '@/lib/motion/defaults';
import { motionProgramStorageId } from '@/lib/motion/showcase-program';
import { createMotionProgramSnapshot } from '@/lib/studio/primitives/motion/render';
import { MotionProjectStore } from '@/main/motion/project-store';
import type { MotionProjectIndexRow } from '@/main/motion/project-index';
import {
  forkMotionProgramForShowcase,
  packageMotionProjectForShowcase,
  resolveShowcaseMotionAsset,
  resolveShowcaseMotionAssetFile,
  resolveShowcaseMotionAssetFrame,
} from '@/main/motion/showcase-package';
import { serveMotionMedia } from '@/main/media/motion';

class MemoryIndex {
  rows = new Map<string, MotionProjectIndexRow>();
  list() {
    return [...this.rows.values()];
  }
  get(id: string) {
    return this.rows.get(id);
  }
  upsert(row: MotionProjectIndexRow) {
    this.rows.set(row.id, row);
  }
  markMissing(id: string, missing: boolean) {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, missing: missing ? 1 : 0 });
  }
  delete(id: string) {
    this.rows.delete(id);
  }
}

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'motion-showcase-package-'));
  const index = new MemoryIndex();
  let counter = 0;
  const store = new MotionProjectStore(
    root,
    index,
    () => new Date('2026-12-12T00:00:00.000Z'),
    () => `prj_test_${++counter}`,
  );

  const document = createBlankMotionDocument({
    name: 'Motion explainer',
    duration: 3,
    fps: 30,
    width: 1280,
    height: 720,
    now: '2026-12-12T00:00:00.000Z',
  });
  document.assets = [
    {
      id: 'asset_logo',
      name: 'Logo',
      sourceName: 'logo.png',
      kind: 'image',
      mimeType: 'image/png',
      path: 'assets/asset_logo/source.png',
      hash: 'a'.repeat(64),
      byteSize: 3,
      frameCount: 1,
      createdAt: '2026-12-12T00:00:00.000Z',
    },
    {
      id: 'asset_missing',
      name: 'Missing clip',
      sourceName: 'missing.mp4',
      kind: 'video',
      mimeType: 'video/mp4',
      path: 'assets/asset_missing/source.mp4',
      hash: 'b'.repeat(64),
      byteSize: 5,
      width: 1920,
      height: 1080,
      duration: 2,
      createdAt: '2026-12-12T00:00:00.000Z',
    },
  ];
  const project = await store.createProject({
    name: 'Motion explainer',
    document,
  });
  const projectRoot = store.getProjectDirectory(project.id);
  await mkdir(path.join(projectRoot, 'assets', 'asset_logo'), {
    recursive: true,
  });
  await writeFile(
    path.join(projectRoot, 'assets', 'asset_logo', 'source.png'),
    Buffer.from([1, 2, 3]),
  );
  await store.saveProject(
    project.id,
    {
      ...document,
      meta: { ...document.meta, id: project.id, name: project.name },
      revision: 1,
    },
    { forceBackup: true },
  );

  return { root, store, projectId: project.id };
}

describe('Motion program packaging for Showcase', () => {
  it('copies assets into a Showcase-owned bundle and reports missing assets', async () => {
    const { root, store, projectId } = await fixture();
    try {
      const packaged = await packageMotionProjectForShowcase(store, projectId);
      expect(packaged.revision).toBe(1);
      expect(packaged.storageId).toBe(motionProgramStorageId(projectId, 1));
      expect(packaged.bundledAssetCount).toBe(1);
      expect(packaged.unresolvedAssets).toEqual(['Missing clip']);
      // Source document keeps its authoring id; storage rewriting happens when
      // the snapshot is pinned.
      expect(packaged.document.meta.id).toBe(projectId);

      const packageRoot = path.join(
        root,
        'showcase-programs',
        packaged.storageId,
      );
      const written = JSON.parse(
        await readFile(path.join(packageRoot, 'document.json'), 'utf8'),
      );
      expect(written.meta.id).toBe(packaged.storageId);
      expect(
        await readFile(
          path.join(packageRoot, 'assets', 'asset_logo', 'source.png'),
        ),
      ).toEqual(Buffer.from([1, 2, 3]));

      const resolved = await resolveShowcaseMotionAsset(
        root,
        packaged.storageId,
        'asset_logo',
      );
      expect(resolved?.mimeType).toBe('image/png');
      expect(resolved?.path.endsWith(path.join('assets', 'asset_logo', 'source.png'))).toBe(
        true,
      );
      expect(
        await resolveShowcaseMotionAsset(root, packaged.storageId, 'asset_missing'),
      ).toBeNull();
      expect(
        await resolveShowcaseMotionAssetFrame(root, packaged.storageId, 'asset_logo', 0),
      ).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('serves packaged assets through the motion media host without opening a project', async () => {
    const { root, store, projectId } = await fixture();
    try {
      const packaged = await packageMotionProjectForShowcase(store, projectId);
      const snapshot = createMotionProgramSnapshot(
        packaged.document,
        packaged.revision,
        { unresolvedAssets: packaged.unresolvedAssets },
      );
      expect(snapshot.document.meta.id).toBe(packaged.storageId);

      let assetStoreOpened = false;
      const assetStore = {
        resolveAsset: async () => {
          assetStoreOpened = true;
          throw new Error('should not open the authoring project');
        },
        resolveAssetFile: async () => null,
        resolveAssetFrame: async () => null,
        resolveStaged: async () => null,
      };
      const response = await serveMotionMedia(
        new Request(
          `qeda-media://motion/${packaged.storageId}/asset_logo`,
        ),
        assetStore,
        { motionDirectory: root },
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(
        new Uint8Array([1, 2, 3]),
      );
      expect(assetStoreOpened).toBe(false);

      const missing = await serveMotionMedia(
        new Request(
          `qeda-media://motion/${packaged.storageId}/asset_missing`,
        ),
        assetStore,
        { motionDirectory: root },
      );
      expect(missing.status).toBe(404);
      const escaped = await serveMotionMedia(
        new Request(
          `qeda-media://motion/${packaged.storageId}/asset_logo/${encodeURIComponent('..')}/${encodeURIComponent('..')}/${encodeURIComponent('project.json')}`,
        ),
        assetStore,
        { motionDirectory: root },
      );
      expect(escaped.status).toBe(404);
      expect(assetStoreOpened).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('resolves model sidecars only inside the packaged model directory', async () => {
    const { root, store, projectId } = await fixture();
    try {
      const opened = await store.openProject(projectId);
      const modelAsset = {
        id: 'asset_model',
        name: 'Model',
        sourceName: 'scene.gltf',
        kind: 'model' as const,
        mimeType: 'model/gltf+json',
        path: 'assets/asset_model/scene.gltf',
        hash: 'c'.repeat(64),
        byteSize: 10,
        createdAt: '2026-12-12T00:00:00.000Z',
      };
      const modelDirectory = path.join(
        store.getProjectDirectory(projectId),
        'assets',
        'asset_model',
      );
      await mkdir(path.join(modelDirectory, 'textures'), { recursive: true });
      await writeFile(path.join(modelDirectory, 'scene.gltf'), '{}');
      await writeFile(path.join(modelDirectory, 'scene.bin'), Buffer.from([9]));
      await writeFile(
        path.join(modelDirectory, 'textures', 'albedo.png'),
        Buffer.from([8]),
      );
      await store.saveProject(
        projectId,
        {
          ...opened.document,
          assets: [...opened.document.assets, modelAsset],
          revision: opened.document.revision + 1,
        },
        { forceBackup: true },
      );

      const packaged = await packageMotionProjectForShowcase(store, projectId);
      const sidecar = await resolveShowcaseMotionAssetFile(
        root,
        packaged.storageId,
        'asset_model',
        'scene.bin',
      );
      expect(sidecar?.path.endsWith(path.join('asset_model', 'scene.bin'))).toBe(
        true,
      );
      expect(sidecar?.mimeType).toBe('application/octet-stream');
      const texture = await resolveShowcaseMotionAssetFile(
        root,
        packaged.storageId,
        'asset_model',
        'textures/albedo.png',
      );
      expect(texture?.mimeType).toBe('image/png');
      expect(
        await resolveShowcaseMotionAssetFile(
          root,
          packaged.storageId,
          'asset_model',
          '../asset_logo/source.png',
        ),
      ).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('forks a pinned package into an editable Motion project with copied assets', async () => {
    const { root, store, projectId } = await fixture();
    try {
      const packaged = await packageMotionProjectForShowcase(store, projectId);
      const snapshot = createMotionProgramSnapshot(
        packaged.document,
        packaged.revision,
      );

      const forked = await forkMotionProgramForShowcase(store, {
        document: snapshot.document,
        name: 'Motion explainer (Showcase fork)',
        now: '2026-12-13T00:00:00.000Z',
      });

      expect(forked.projectId).not.toBe(projectId);
      expect(forked.document.meta.id).toBe(forked.projectId);
      expect(forked.document.meta.name).toBe('Motion explainer (Showcase fork)');
      expect(forked.revision).toBe(1);
      expect(forked.storageId).toBe(
        motionProgramStorageId(forked.projectId, 1),
      );
      expect(forked.unresolvedAssets).toEqual(['Missing clip']);

      const opened = await store.openProject(forked.projectId);
      expect(opened.document.meta.id).toBe(forked.projectId);
      expect(opened.document.assets).toHaveLength(2);
      expect(
        await readFile(
          path.join(
            store.getProjectDirectory(forked.projectId),
            'assets',
            'asset_logo',
            'source.png',
          ),
        ),
      ).toEqual(Buffer.from([1, 2, 3]));

      // The forked project is packaged immediately so a snapshot created from
      // it can resolve media through its own Showcase-owned bundle.
      const forkedSnapshot = createMotionProgramSnapshot(
        forked.document,
        forked.revision,
        { unresolvedAssets: forked.unresolvedAssets },
      );
      expect(forkedSnapshot.document.meta.id).toBe(forked.storageId);
      expect(
        await resolveShowcaseMotionAsset(
          root,
          forked.storageId,
          'asset_logo',
        ),
      ).not.toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('forks a legacy embedded program through its source package when available', async () => {
    const { root, store, projectId } = await fixture();
    try {
      const packaged = await packageMotionProjectForShowcase(store, projectId);
      const legacyDocument = {
        ...packaged.document,
        meta: { ...packaged.document.meta, id: projectId },
      };

      const forked = await forkMotionProgramForShowcase(store, {
        document: legacyDocument,
        name: 'Legacy fork',
        now: '2026-12-13T00:00:00.000Z',
      });

      expect(forked.document.meta.id).toBe(forked.projectId);
      expect(
        await resolveShowcaseMotionAsset(root, forked.storageId, 'asset_logo'),
      ).not.toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('falls back to authoring project assets for legacy embedded programs without a package', async () => {
    const { root, store, projectId } = await fixture();
    try {
      const opened = await store.openProject(projectId);

      const forked = await forkMotionProgramForShowcase(store, {
        document: opened.document,
        name: 'Legacy unfiled fork',
        now: '2026-12-13T00:00:00.000Z',
      });

      expect(forked.document.meta.id).toBe(forked.projectId);
      expect(forked.storageId).toBe(
        motionProgramStorageId(forked.projectId, 1),
      );
      expect(
        await resolveShowcaseMotionAsset(root, forked.storageId, 'asset_logo'),
      ).not.toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
