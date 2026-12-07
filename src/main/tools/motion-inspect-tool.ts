/**
 * main/tools/motion-inspect-tool.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Scoped, read-only document inspection for the Motion Copilot (`motion.inspect`).
 *
 * Keeps context bounded (capped at 50 items per call) so the agent can inspect
 * scenes, node trees, animated channels, assets, and clips without dumping the
 * full document or inventing IDs.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { tool } from 'ai';
import { z } from 'zod';
import type {
  MotionClip,
  MotionDocument,
  MotionNode,
  MotionScene,
  MotionSelection,
} from '../../lib/motion/types.js';

const MAX_ITEMS = 50;

export interface MotionInspectContext {
  getDocument: () => MotionDocument;
  getSelection?: () => MotionSelection;
  getPlayheadSeconds?: () => number;
  isAssetMissing?: (assetId: string) => Promise<boolean>;
}

function findNodeWithScene(
  doc: MotionDocument,
  nodeId: string,
  sceneId?: string,
): { scene: MotionScene; node: MotionNode } | undefined {
  const scenes = sceneId
    ? doc.scenes.filter((s) => s.id === sceneId)
    : doc.scenes;
  for (const scene of scenes) {
    const node = scene.nodes.find((n) => n.id === nodeId);
    if (node) return { scene, node };
  }
  return undefined;
}

function collectAncestors(
  scene: MotionScene,
  node: MotionNode,
  limit: number,
): Array<{ id: string; name: string; type: string }> {
  const byId = new Map(scene.nodes.map((n) => [n.id, n]));
  const ancestors: Array<{ id: string; name: string; type: string }> = [];
  const seen = new Set<string>([node.id]);
  let currentParentId = node.parentId;
  while (currentParentId && !seen.has(currentParentId) && ancestors.length < limit) {
    seen.add(currentParentId);
    const parent = byId.get(currentParentId);
    if (!parent) break;
    ancestors.unshift({ id: parent.id, name: parent.name, type: parent.type });
    currentParentId = parent.parentId;
  }
  return ancestors;
}

function collectAnimatedChannels(
  doc: MotionDocument,
  scene: MotionScene,
  nodeId: string,
  limit: number,
) {
  const clips: MotionClip[] = [
    ...(scene.timeline.clips ?? []),
    ...(doc.timeline.clips ?? []),
  ];
  const seenClipIds = new Set<string>();
  const channels: Array<{
    clipId: string;
    clipName: string;
    channelId: string;
    property: string;
    keyframeCount: number;
    timeRange: [number, number] | null;
  }> = [];

  for (const clip of clips) {
    if (seenClipIds.has(clip.id)) continue;
    seenClipIds.add(clip.id);
    for (const ch of clip.channels) {
      if (ch.targetId !== nodeId) continue;
      let minTime = Infinity;
      let maxTime = -Infinity;
      for (const keyframe of ch.keyframes) {
        minTime = Math.min(minTime, keyframe.time);
        maxTime = Math.max(maxTime, keyframe.time);
      }
      channels.push({
        clipId: clip.id,
        clipName: clip.name,
        channelId: ch.id,
        property: ch.property,
        keyframeCount: ch.keyframes.length,
        timeRange: Number.isFinite(minTime) ? [minTime, maxTime] : null,
      });
      if (channels.length >= limit) return channels;
    }
  }
  return channels;
}

function collectAssetIds(value: unknown, result = new Set<string>()): Set<string> {
  if (!value || typeof value !== 'object') return result;
  if (Array.isArray(value)) {
    for (const item of value) collectAssetIds(item, result);
    return result;
  }
  for (const [key, child] of Object.entries(value)) {
    if (/^(?:assetId|modelAssetId|imageAssetId|environmentAssetId|fontAssetId)$/.test(key) && typeof child === 'string') {
      result.add(child);
    } else if (key === 'poolAssetIds' && Array.isArray(child)) {
      for (const id of child) if (typeof id === 'string') result.add(id);
    } else {
      collectAssetIds(child, result);
    }
  }
  return result;
}

export function createMotionInspectTool(context: MotionInspectContext) {
  const inspectTool = tool({
    description:
      'Read-only inspection of the current Motion document. Always call before editing existing nodes, assets, or clips so you never invent IDs. Scopes: "context" (active scene, selection, playhead, scene list), "scene" (node tree + timeline/clip summary), "node" (node props, ancestors, children, animated channels), "search" (find nodes, assets, or clips). All returned collections are capped at 50 items.',
    inputSchema: z.object({
      scope: z.enum(['context', 'scene', 'node', 'search']),
      sceneId: z.string().optional().describe('Target scene ID (defaults to active scene for "scene").'),
      nodeId: z.string().optional().describe('Target node ID for "node" scope (defaults to selected node if any).'),
      query: z.string().optional().describe('Case-insensitive substring match on id, name, or type for "search".'),
      kind: z.enum(['all', 'node', 'asset', 'clip']).optional(),
      type: z.string().optional().describe('Filter by node type or asset kind in "search".'),
      missingAsset: z.boolean().optional().describe('In "search", return nodes referencing missing assetIds or assets with missing paths.'),
      limit: z.number().int().min(1).max(MAX_ITEMS).optional(),
    }),
    execute: async ({ scope, sceneId, nodeId, query, kind = 'all', type, missingAsset, limit }) => {
      const doc = context.getDocument();
      const cap = Math.min(limit ?? MAX_ITEMS, MAX_ITEMS);

      if (scope === 'context') {
        const activeScene = doc.scenes.find((s) => s.id === doc.activeSceneId);
        const selection = context.getSelection?.() ?? null;
        const playheadSeconds = context.getPlayheadSeconds?.() ?? null;
        const scenes = doc.scenes.slice(0, cap).map((s) => ({
          id: s.id,
          name: s.name,
          nodeCount: s.nodes.length,
          duration: s.timeline.duration,
          cameraId: s.cameraId,
        }));
        return {
          scope: 'context' as const,
          project: {
            id: doc.meta.id,
            name: doc.meta.name,
            revision: doc.revision,
            output: doc.meta.output,
          },
          activeSceneId: doc.activeSceneId,
          selection,
          playheadSeconds,
          workArea: activeScene?.timeline.workArea ?? doc.timeline.workArea ?? null,
          scenes,
          totalScenes: doc.scenes.length,
          scenesTruncated: doc.scenes.length > scenes.length,
          counts: {
            scenes: doc.scenes.length,
            nodes: doc.scenes.reduce((sum, s) => sum + s.nodes.length, 0),
            assets: doc.assets.length,
            clips: doc.timeline.clips.length,
          },
        };
      }

      if (scope === 'scene') {
        const targetId = sceneId ?? doc.activeSceneId;
        const scene = doc.scenes.find((s) => s.id === targetId);
        if (!scene) {
          return {
            scope: 'scene' as const,
            error: `Scene "${targetId}" not found.`,
          };
        }
        const sceneClips = scene.timeline.clips?.length ? scene.timeline.clips : doc.timeline.clips;
        const sceneTracks = scene.timeline.tracks?.length ? scene.timeline.tracks : doc.timeline.tracks;
        const truncated =
          scene.nodes.length > cap ||
          sceneClips.length > cap ||
          sceneTracks.length > cap;
        const nodes = scene.nodes.slice(0, cap).map((n) => ({
          id: n.id,
          name: n.name,
          type: n.type,
          parentId: n.parentId,
          visible: n.visible,
          locked: n.locked,
          transform: n.transform,
        }));
        const clips = sceneClips.slice(0, cap)
          .map((c) => ({
            id: c.id,
            name: c.name,
            duration: c.duration,
            channelCount: c.channels.length,
          }));
        const tracks = sceneTracks.slice(0, cap)
          .map((t) => ({
            id: t.id,
            name: t.name,
            targetId: t.targetId,
            muted: t.muted,
            locked: t.locked,
            placementCount: t.placements.length,
          }));
        return {
          scope: 'scene' as const,
          sceneId: scene.id,
          name: scene.name,
          cameraId: scene.cameraId,
          background: scene.background ?? null,
          duration: scene.timeline.duration,
          workArea: scene.timeline.workArea ?? null,
          totalNodes: scene.nodes.length,
          totalTracks: sceneTracks.length,
          totalClips: sceneClips.length,
          truncated,
          nodes,
          tracks,
          clips,
        };
      }

      if (scope === 'node') {
        const selection = context.getSelection?.() ?? null;
        const resolvedNodeId =
          nodeId ?? (selection?.kind === 'node' ? selection.nodeId : undefined);
        if (!resolvedNodeId) {
          return {
            scope: 'node' as const,
            error: 'nodeId is required when no node is selected.',
          };
        }
        const match = findNodeWithScene(doc, resolvedNodeId, sceneId);
        if (!match) {
          return {
            scope: 'node' as const,
            error: `Node "${resolvedNodeId}" not found.`,
          };
        }
        const { scene, node } = match;
        const ancestors = collectAncestors(scene, node, cap);
        const allChildren = scene.nodes
          .filter((n) => n.parentId === node.id);
        const children = allChildren
          .slice(0, cap)
          .map((n) => ({ id: n.id, name: n.name, type: n.type, visible: n.visible }));
        const animatedChannels = collectAnimatedChannels(doc, scene, node.id, cap);
        const allChannels = collectAnimatedChannels(doc, scene, node.id, Number.MAX_SAFE_INTEGER);
        return {
          scope: 'node' as const,
          sceneId: scene.id,
          node,
          ancestors,
          ancestorsTruncated: ancestors.length >= cap,
          children,
          totalChildren: allChildren.length,
          childrenTruncated: allChildren.length > children.length,
          animatedChannels,
          totalAnimatedChannels: allChannels.length,
          animatedChannelsTruncated: allChannels.length > animatedChannels.length,
        };
      }

      // scope === 'search'
      const q = query?.trim().toLowerCase();
      const assetById = new Map(doc.assets.map((a) => [a.id, a]));
      const missingCache = new Map<string, boolean>();
      const assetIsMissing = async (assetId: string): Promise<boolean> => {
        if (assetId.startsWith('missing:') || !assetById.has(assetId)) return true;
        const cached = missingCache.get(assetId);
        if (cached !== undefined) return cached;
        const missing = context.isAssetMissing
          ? await context.isAssetMissing(assetId)
          : false;
        missingCache.set(assetId, missing);
        return missing;
      };
      const results: Array<Record<string, unknown>> = [];
      let totalMatches = 0;

      const pushResult = (item: Record<string, unknown>) => {
        totalMatches++;
        if (results.length < cap) results.push(item);
      };

      if (kind === 'all' || kind === 'node') {
        const scenes = sceneId ? doc.scenes.filter((s) => s.id === sceneId) : doc.scenes;
        for (const scene of scenes) {
          for (const n of scene.nodes) {
            if (type && n.type !== type) continue;
            if (q && !n.id.toLowerCase().includes(q) && !n.name.toLowerCase().includes(q) && !n.type.toLowerCase().includes(q)) {
              continue;
            }
            if (missingAsset) {
              const refs = [...collectAssetIds(n.props)];
              const isMissing =
                n.props.missingAsset === true ||
                (refs.length === 0 && ['model.gltf', 'screen.image', 'screen.video'].includes(n.type)) ||
                (await Promise.all(refs.map(assetIsMissing))).some(Boolean);
              if (!isMissing) continue;
            }
            pushResult({
              kind: 'node',
              sceneId: scene.id,
              id: n.id,
              name: n.name,
              type: n.type,
              parentId: n.parentId,
              visible: n.visible,
            });
          }
          const background = scene.background;
          if (
            missingAsset &&
            background?.type === 'environment' &&
            (await assetIsMissing(background.assetId))
          ) {
            pushResult({
              kind: 'scene-background',
              sceneId: scene.id,
              id: scene.id,
              name: scene.name,
              assetId: background.assetId,
              assetKind: 'environment',
            });
          }
        }
      }

      if (kind === 'all' || kind === 'asset') {
        for (const a of doc.assets) {
          if (type && a.kind !== type) continue;
          if (q && !a.id.toLowerCase().includes(q) && !a.name.toLowerCase().includes(q) && !a.kind.toLowerCase().includes(q)) {
            continue;
          }
          if (missingAsset && !(await assetIsMissing(a.id))) continue;
          pushResult({
            kind: 'asset',
            id: a.id,
            name: a.name,
            assetKind: a.kind,
            path: a.path,
          });
        }
      }

      if (kind === 'all' || kind === 'clip') {
        for (const c of doc.timeline.clips) {
          if (type) continue;
          if (q && !c.id.toLowerCase().includes(q) && !c.name.toLowerCase().includes(q)) {
            continue;
          }
          if (missingAsset) continue;
          pushResult({
            kind: 'clip',
            id: c.id,
            name: c.name,
            duration: c.duration,
            channelCount: c.channels.length,
          });
        }
      }

      return {
        scope: 'search' as const,
        totalMatches,
        truncated: totalMatches > results.length,
        results,
      };
    },
  });

  return { 'motion.inspect': inspectTool };
}

export type MotionInspectTools = ReturnType<typeof createMotionInspectTool>;
