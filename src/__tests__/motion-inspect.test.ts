/**
 * __tests__/motion-inspect.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Unit tests for `motion.inspect` (scoped document read for Motion Copilot).
 */

import { createMotionInspectTool } from '../main/tools/motion-inspect-tool';
import { createStarterMotionDocument } from '../lib/motion/defaults';
import type { MotionNode } from '../lib/motion/types';

function makeNode(id: string, name: string, parentId: string | null = null): MotionNode {
  return {
    id,
    type: 'primitive.box',
    name,
    parentId,
    visible: true,
    locked: false,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    props: {},
  };
}

describe('motion.inspect', () => {
  it('returns active context, selection, and playhead', async () => {
    const doc = createStarterMotionDocument();
    const { 'motion.inspect': inspect } = createMotionInspectTool({
      getDocument: () => doc,
      getSelection: () => ({ kind: 'node', nodeId: 'hero-1' }),
      getPlayheadSeconds: () => 2.5,
    });

    const result = (await inspect.execute!(
      { scope: 'context' },
      { toolCallId: 'tc-1', messages: [], context: undefined as never },
    )) as Record<string, unknown>;

    expect(result.scope).toBe('context');
    expect(result.activeSceneId).toBe(doc.activeSceneId);
    expect(result.selection).toEqual({ kind: 'node', nodeId: 'hero-1' });
    expect(result.playheadSeconds).toBe(2.5);
    expect(Array.isArray(result.scenes)).toBe(true);
  });

  it('caps scene node output at 50 items and sets truncated', async () => {
    const doc = createStarterMotionDocument();
    const scene = doc.scenes[0];
    scene.nodes = Array.from({ length: 65 }, (_, i) => makeNode(`n-${i}`, `Node ${i}`));

    const { 'motion.inspect': inspect } = createMotionInspectTool({
      getDocument: () => doc,
    });

    const result = (await inspect.execute!(
      { scope: 'scene', sceneId: scene.id },
      { toolCallId: 'tc-2', messages: [], context: undefined as never },
    )) as { totalNodes: number; truncated: boolean; nodes: unknown[] };

    expect(result.totalNodes).toBe(65);
    expect(result.truncated).toBe(true);
    expect(result.nodes).toHaveLength(50);
  });

  it('returns node ancestors, children, and animated channels', async () => {
    const doc = createStarterMotionDocument();
    const scene = doc.scenes[0];
    const root = makeNode('root-1', 'Root');
    const child = makeNode('child-1', 'Child', 'root-1');
    const grand = makeNode('grand-1', 'Grandchild', 'child-1');
    scene.nodes = [root, child, grand];
    doc.timeline.clips = [
      {
        id: 'clip-1',
        name: 'Spin',
        duration: 2,
        channels: [
          {
            id: 'ch-1',
            targetId: 'child-1',
            property: 'rotation.y',
            keyframes: [
              { id: 'k1', time: 0, value: 0, easing: { type: 'linear' } },
              { id: 'k2', time: 2, value: 360, easing: { type: 'linear' } },
            ],
          },
        ],
      },
    ];

    const { 'motion.inspect': inspect } = createMotionInspectTool({
      getDocument: () => doc,
    });

    const result = (await inspect.execute!(
      { scope: 'node', nodeId: 'child-1' },
      { toolCallId: 'tc-3', messages: [], context: undefined as never },
    )) as {
      ancestors: Array<{ id: string }>;
      children: Array<{ id: string }>;
      animatedChannels: Array<{ property: string; keyframeCount: number }>;
    };

    expect(result.ancestors.map((a) => a.id)).toEqual(['root-1']);
    expect(result.children.map((c) => c.id)).toEqual(['grand-1']);
    expect(result.animatedChannels).toHaveLength(1);
    expect(result.animatedChannels[0]).toEqual(
      expect.objectContaining({ property: 'rotation.y', keyframeCount: 2 }),
    );
  });

  it('searches nodes with missing assets', async () => {
    const doc = createStarterMotionDocument();
    const scene = doc.scenes[0];
    scene.nodes = [
      {
        ...makeNode('n-ok', 'Good'),
        props: { assetId: 'asset-exists' },
      },
      {
        ...makeNode('n-bad', 'Broken'),
        props: { assetId: 'asset-missing' },
      },
    ];
    doc.assets = [
      {
        id: 'asset-exists',
        name: 'hero.glb',
        kind: 'model',
        mimeType: 'model/gltf-binary',
        path: 'assets/hero.glb',
        hash: 'abc',
        byteSize: 100,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const { 'motion.inspect': inspect } = createMotionInspectTool({
      getDocument: () => doc,
    });

    const result = (await inspect.execute!(
      { scope: 'search', kind: 'node', missingAsset: true },
      { toolCallId: 'tc-4', messages: [], context: undefined as never },
    )) as unknown as { results: Array<{ id: string }> };

    expect(result.results.map((r) => r.id)).toEqual(['n-bad']);
  });

  it('finds bundle-missing files and missing environment backgrounds', async () => {
    const doc = createStarterMotionDocument();
    const scene = doc.scenes[0];
    scene.background = { type: 'environment', assetId: 'asset-env' };
    doc.assets = [
      {
        id: 'asset-env',
        name: 'studio.hdr',
        kind: 'environment',
        mimeType: 'image/vnd.radiance',
        path: 'assets/studio.hdr',
        hash: 'abc',
        byteSize: 100,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const { 'motion.inspect': inspect } = createMotionInspectTool({
      getDocument: () => doc,
      isAssetMissing: async (assetId) => assetId === 'asset-env',
    });

    const result = (await inspect.execute!(
      { scope: 'search', kind: 'all', missingAsset: true },
      { toolCallId: 'tc-5', messages: [], context: undefined as never },
    )) as unknown as { results: Array<{ kind: string; assetId?: string }> };

    expect(result.results).toContainEqual(
      expect.objectContaining({ kind: 'asset', id: 'asset-env' }),
    );
    expect(result.results).toContainEqual(
      expect.objectContaining({
        kind: 'scene-background',
        assetId: 'asset-env',
      }),
    );
  });
});
