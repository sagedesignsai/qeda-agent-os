import {
  createBlankMotionDocument,
  createEmptyMotionDocument,
} from '@/lib/motion/defaults';
import { applyMotionOps, type MotionOpRequest } from '@/lib/motion/ops';
import {
  buildBuilderPackageImportOps,
  collectLatestBuilderPackage,
  collectBuilderPackages,
  readBuilderPackageMetadata,
  summarizeBuilderPackage,
  type BuilderPackage,
} from '@/lib/builder/model-package';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function modelAsset(id: string, collection: string, hash = HASH_A) {
  return {
    id,
    name: collection,
    kind: 'model' as const,
    mimeType: 'model/gltf-binary',
    path: `assets/${id}/source.glb`,
    hash,
    byteSize: 1024,
    createdAt: '2026-11-28T10:00:00.000Z',
    metadata: {
      builderPackage: {
        packageId: 'builder-package:project:architect',
        name: 'Sports Complex',
        mode: 'architect',
        collection,
        createdAt: '2026-11-28T10:00:00.000Z',
      },
      stats: { triangles: 1200 },
    },
  };
}

function documentWithPackage(): ReturnType<typeof createEmptyMotionDocument> {
  const doc = createEmptyMotionDocument({ id: 'builder-preview' });
  const ops: MotionOpRequest[] = [
    { op: 'asset.add', ...modelAsset('asset-roof', 'Roof') } as MotionOpRequest,
    { op: 'asset.add', ...modelAsset('asset-stone', 'Stone Volumes') } as MotionOpRequest,
    {
      op: 'scene.node.add',
      nodeId: 'node-roof',
      type: 'model.gltf',
      name: 'Roof',
      props: { assetId: 'asset-roof', castShadow: true, receiveShadow: true },
    } as MotionOpRequest,
    {
      op: 'scene.node.add',
      nodeId: 'node-stone',
      type: 'model.gltf',
      name: 'Stone Volumes',
      props: { assetId: 'asset-stone', castShadow: true, receiveShadow: true },
    } as MotionOpRequest,
  ];
  return applyMotionOps(doc, ops);
}

describe('builder model package', () => {
  it('derives a package from tagged model assets in the preview', () => {
    const doc = documentWithPackage();
    const packages = collectBuilderPackages(doc);
    expect(packages).toHaveLength(1);
    const pkg = packages[0];
    expect(pkg.packageId).toBe('builder-package:project:architect');
    expect(pkg.name).toBe('Sports Complex');
    expect(pkg.mode).toBe('architect');
    expect(pkg.collections.map((collection) => collection.name)).toEqual([
      'Roof',
      'Stone Volumes',
    ]);
    expect(summarizeBuilderPackage(pkg)).toEqual({
      collectionCount: 2,
      triangles: 2400,
      bytes: 2048,
    });
  });

  it('ignores untagged models and reads metadata defensively', () => {
    const doc = documentWithPackage();
    const untagged = applyMotionOps(doc, [
      {
        op: 'asset.add',
        id: 'asset-plain',
        name: 'Plain',
        kind: 'model',
        mimeType: 'model/gltf-binary',
        path: 'assets/asset-plain/source.glb',
        hash: HASH_B,
        byteSize: 10,
        createdAt: '2026-11-28T10:00:00.000Z',
      } as MotionOpRequest,
      {
        op: 'scene.node.add',
        nodeId: 'node-plain',
        type: 'model.gltf',
        name: 'Plain',
        props: { assetId: 'asset-plain' },
      } as MotionOpRequest,
    ]);
    expect(collectLatestBuilderPackage(untagged)?.collections).toHaveLength(2);
    expect(
      readBuilderPackageMetadata(untagged.assets.find((asset) => asset.id === 'asset-plain')),
    ).toBeNull();
  });

  it('imports as a root group, collection groups and model nodes', () => {
    const source = documentWithPackage();
    const pkg = collectLatestBuilderPackage(source);
    expect(pkg).not.toBeNull();

    const target = createEmptyMotionDocument({ id: 'target-project' });
    const plan = buildBuilderPackageImportOps(target, pkg as BuilderPackage, {
      transform: { position: [4, 0, -2] },
    });
    const imported = applyMotionOps(target, plan.ops);
    const root = imported.scene.nodes.find((node) => node.id === plan.rootNodeId);
    expect(root?.type).toBe('scene.group');
    expect(root?.props.builderPackageId).toBe(pkg?.packageId);
    expect(root?.transform.position).toEqual([4, 0, -2]);

    const collectionGroups = imported.scene.nodes.filter(
      (node) => node.parentId === plan.rootNodeId && node.type === 'scene.group',
    );
    expect(collectionGroups.map((node) => node.name)).toEqual([
      'Roof',
      'Stone Volumes',
    ]);
    for (const group of collectionGroups) {
      const models = imported.scene.nodes.filter(
        (node) => node.parentId === group.id && node.type === 'model.gltf',
      );
      expect(models).toHaveLength(1);
      expect(imported.assets.some((asset) => asset.id === models[0].props.assetId)).toBe(
        true,
      );
    }
  });

  it('imports into a populated project without touching its existing content', () => {
    const source = documentWithPackage();
    const pkg = collectLatestBuilderPackage(source) as BuilderPackage;
    const target = createBlankMotionDocument({
      id: 'existing-project',
      name: 'Existing project',
    });
    const existingNodes = target.scene.nodes.map((node) => node.id);
    const existingAssetCount = target.assets.length;
    const existingClipCount = target.timeline.clips.length;

    const plan = buildBuilderPackageImportOps(target, pkg);
    const imported = applyMotionOps(target, plan.ops);

    expect(imported.meta.id).toBe('existing-project');
    expect(imported.meta.name).toBe('Existing project');
    for (const nodeId of existingNodes) {
      expect(imported.scene.nodes.some((node) => node.id === nodeId)).toBe(true);
    }
    expect(imported.assets.length).toBeGreaterThanOrEqual(existingAssetCount);
    expect(imported.timeline.clips).toHaveLength(existingClipCount);
  });

  it('re-imports into the same root and preserves its placement', () => {
    const firstSource = documentWithPackage();
    const firstPackage = collectLatestBuilderPackage(firstSource) as BuilderPackage;
    const target = createEmptyMotionDocument({ id: 'target-project' });
    const firstPlan = buildBuilderPackageImportOps(target, firstPackage, {
      transform: { position: [10, 0, 0] },
    });
    const importedOnce = applyMotionOps(target, firstPlan.ops);

    // New export: same package id, one replacement collection asset.
    const secondSource = createEmptyMotionDocument({ id: 'builder-preview-2' });
    const secondDoc = applyMotionOps(secondSource, [
      {
        op: 'asset.add',
        ...modelAsset('asset-roof-v2', 'Roof', HASH_B),
      } as MotionOpRequest,
      {
        op: 'scene.node.add',
        nodeId: 'node-roof-v2',
        type: 'model.gltf',
        name: 'Roof',
        props: { assetId: 'asset-roof-v2' },
      } as MotionOpRequest,
    ]);
    const secondPackage = collectLatestBuilderPackage(secondDoc) as BuilderPackage;
    const secondPlan = buildBuilderPackageImportOps(importedOnce, secondPackage);
    expect(secondPlan.created).toBe(false);
    expect(secondPlan.rootNodeId).toBe(firstPlan.rootNodeId);

    const importedTwice = applyMotionOps(importedOnce, secondPlan.ops);
    const roots = importedTwice.scene.nodes.filter(
      (node) =>
        node.type === 'scene.group' &&
        node.props.builderPackageId === secondPackage.packageId,
    );
    expect(roots).toHaveLength(1);
    expect(roots[0].transform.position).toEqual([10, 0, 0]);
    const collectionGroups = importedTwice.scene.nodes.filter(
      (node) => node.parentId === roots[0].id,
    );
    expect(collectionGroups).toHaveLength(1);
    expect(collectionGroups[0].name).toBe('Roof');
    const model = importedTwice.scene.nodes.find(
      (node) => node.parentId === collectionGroups[0].id,
    );
    expect(model?.props.assetId).toBe('asset-roof-v2');
  });
});