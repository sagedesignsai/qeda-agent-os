import { createEmptyMotionDocument } from '@/lib/motion/defaults';
import {
  applyMotionOps,
  type MotionOpRequest,
} from '@/lib/motion/ops';
import type { MotionDocument } from '@/lib/motion/types';
import { collectLatestBuilderPackage } from '@/lib/builder/model-package';
import { createBuilderPackageTools } from '@/main/tools/builder-package';
import type { MotionToolContext } from '@/main/tools/motion';

const HASH = 'c'.repeat(64);

function packageDocument(): MotionDocument {
  const doc = createEmptyMotionDocument({ id: 'builder-preview' });
  const ops: MotionOpRequest[] = [
    {
      op: 'asset.add',
      id: 'asset-roof',
      name: 'Roof',
      kind: 'model',
      mimeType: 'model/gltf-binary',
      path: 'assets/asset-roof/source.glb',
      hash: HASH,
      byteSize: 4096,
      createdAt: '2026-11-28T10:00:00.000Z',
      metadata: {
        builderPackage: {
          packageId: 'builder-package:project:architect',
          name: 'Architect',
          mode: 'architect',
          collection: 'Roof',
        },
        report: { tri_count: 5000 },
      },
    } as MotionOpRequest,
    {
      op: 'scene.node.add',
      nodeId: 'node-roof',
      type: 'model.gltf',
      name: 'Roof',
      props: { assetId: 'asset-roof', castShadow: true, receiveShadow: true },
    } as MotionOpRequest,
  ];
  return applyMotionOps(doc, ops);
}

function contextFor(initial: MotionDocument): {
  context: MotionToolContext;
  current: () => MotionDocument;
} {
  let doc = initial;
  return {
    context: {
      getDocument: () => doc,
      apply: (plan) => {
        doc = applyMotionOps(doc, plan.ops, { now: '2026-11-28T10:01:00.000Z' });
        return {
          document: doc,
          revision: doc.revision,
          applied: plan.ops.length,
          diff: plan.diff,
          warnings: [],
        };
      },
    },
    current: () => doc,
  };
}

async function execute<T>(tool: unknown, input: Record<string, unknown>): Promise<T> {
  const executable = tool as {
    execute: (input: Record<string, unknown>, options: unknown) => Promise<T>;
  };
  return executable.execute(input, {
    messages: [],
    toolCallId: 'test-call',
  });
}

describe('builder package tools', () => {
  it('reports the package and its budget', async () => {
    const { context } = contextFor(packageDocument());
    const tools = createBuilderPackageTools(context);
    const result = await execute<{
      success: boolean;
      collectionCount: number;
      triangles: number;
      bytes: number;
    }>(tools['builder.package.status'], {});
    expect(result.success).toBe(true);
    expect(result.collectionCount).toBe(1);
    expect(result.triangles).toBe(5000);
    expect(result.bytes).toBe(4096);
  });

  it('renames the package for import', async () => {
    const state = contextFor(packageDocument());
    const tools = createBuilderPackageTools(state.context);
    const result = await execute<{ success: boolean; name: string }>(
      tools['builder.package.finalize'],
      { name: 'Sports Complex' },
    );
    expect(result.success).toBe(true);
    expect(result.name).toBe('Sports Complex');
    expect(collectLatestBuilderPackage(state.current())?.name).toBe(
      'Sports Complex',
    );
  });

  it('resets the preview package without touching the project', async () => {
    const state = contextFor(packageDocument());
    const tools = createBuilderPackageTools(state.context);
    const result = await execute<{ success: boolean; removed: number }>(
      tools['builder.package.reset'],
      {},
    );
    expect(result.success).toBe(true);
    expect(result.removed).toBe(1);
    expect(collectLatestBuilderPackage(state.current())).toBeNull();
    expect(state.current().assets).toHaveLength(0);
  });
});