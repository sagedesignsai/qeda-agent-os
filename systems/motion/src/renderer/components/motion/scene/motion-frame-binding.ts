/**
 * components/motion/scene/motion-frame-binding.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Applies one evaluated Motion frame to an existing Three.js graph. The editor's
 * live clock and the export renderer's fixed timestamps share this function so a
 * frame cannot look one way on screen and another way in the file.
 */

import { PerspectiveCamera } from 'three';
import type { Group, Material, Object3D } from 'three';

import { evaluateMotionFrame } from '../../../../lib/motion/evaluate';
import type { MotionDocument, MotionNode } from '../../../../lib/motion/types';
import { getMotionAnimatedPropApplier } from './animated-props';
import {
  applyCameraPose,
  resolveAimTarget,
  resolveFocusDistance,
  type MotionCameraView,
} from './camera-pose';

export type { MotionCameraView } from './camera-pose';

export function motionNumberProp(node: MotionNode, key: string, fallback: number): number {
  const value = node.props[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function applyOpacity(
  object: Object3D,
  inheritedOpacity: number,
  opacityById: Map<string, number>,
): void {
  const nodeId = object.userData.motionNodeId;
  const nodeOpacity = typeof nodeId === 'string' ? opacityById.get(nodeId) ?? 1 : 1;
  const opacity = inheritedOpacity * nodeOpacity;
  const mesh = object as Object3D & { material?: Material | Material[] };

  if (mesh.material) {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const mutable = material as Material & {
        opacity: number;
        transparent: boolean;
        depthWrite: boolean;
        userData: Record<string, unknown>;
      };
      if (typeof mutable.opacity !== 'number') continue;
      const baseOpacity =
        typeof mutable.userData.motionBaseOpacity === 'number'
          ? mutable.userData.motionBaseOpacity
          : mutable.opacity;
      mutable.userData.motionBaseOpacity = baseOpacity;
      const transparent = baseOpacity * opacity < 1;
      if (mutable.transparent !== transparent) {
        mutable.transparent = transparent;
        mutable.depthWrite = !transparent;
        mutable.needsUpdate = true;
      }
      mutable.opacity = baseOpacity * opacity;
    }
  }

  for (const child of object.children) applyOpacity(child, opacity, opacityById);
}

function applyFontSize(object: Object3D, node: MotionNode): void {
  const size = node.props.fontSize;
  if (typeof size !== 'number' || !Number.isFinite(size)) return;
  object.traverse((child) => {
    const baseSize = child.userData.motionBaseFontSize;
    if (typeof baseSize === 'number' && baseSize > 0) {
      child.scale.setScalar(size / baseSize);
    }
  });
}

function applyLightIntensity(object: Object3D, node: MotionNode): void {
  const intensity = node.props.intensity;
  if (typeof intensity !== 'number' || !Number.isFinite(intensity)) return;
  object.traverse((child) => {
    const light = child as Object3D & { isLight?: boolean; intensity?: number };
    if (light.isLight && typeof light.intensity === 'number') {
      light.intensity = intensity;
    }
  });
}

export function applyMotionFrame({
  doc,
  time,
  groups,
  scene,
  camera,
  viewMode,
  zoom,
  writeTransforms = true,
  selectedNodeId,
  cachedProjection,
}: {
  doc: MotionDocument;
  time: number;
  groups: Map<string, Group>;
  scene: Object3D;
  camera: unknown;
  viewMode: MotionCameraView;
  zoom: number;
  writeTransforms?: boolean;
  /** Node being edited in the viewport; skip its animated transform in editorial mode. */
  selectedNodeId?: string;
  /** Editor memo so camera projection is only rebuilt when fov/near/far change. */
  cachedProjection?: { current: string | null };
}): void {
  const motionScene = doc.scenes.find((candidate) => candidate.id === doc.activeSceneId);
  const frame = evaluateMotionFrame(
    {
      id: doc.activeSceneId,
      nodes: doc.scene.nodes,
      timeline: doc.timeline,
      ...(motionScene ? { name: motionScene.name, cameraId: motionScene.cameraId } : {}),
    },
    time,
  );
  const opacityById = new Map<string, number>();

  for (const node of frame.nodes) {
    const group = groups.get(node.id);
    if (!group) continue;

    // In editorial mode, skip writing animated transforms for the selected node
    // so the user's gizmo changes persist instead of being overwritten by animation.
    const skipTransform = viewMode === 'editorial' && selectedNodeId === node.id;
    if (writeTransforms && !skipTransform) {
      group.position.set(...node.transform.position);
      group.rotation.set(...node.transform.rotation);
      group.scale.set(...node.transform.scale);
    }
    group.visible = node.visible;
    opacityById.set(node.id, motionNumberProp(node, 'opacity', 1));
    applyFontSize(group, node);
    applyLightIntensity(group, node);
    const applier = getMotionAnimatedPropApplier(node.type);
    if (applier) applier(group, node);
  }

  applyOpacity(scene, 1, opacityById);

  const hasWorld = frame.nodes.some((node) => node.type.startsWith('world.'));
  const cameraNode =
    (motionScene?.cameraId
      ? frame.nodes.find((node) => node.id === motionScene.cameraId)
      : undefined) ?? frame.nodes.find((node) => node.type.startsWith('camera.'));
  if (camera instanceof PerspectiveCamera) {
    const fov = cameraNode ? motionNumberProp(cameraNode, 'fov', camera.fov) : camera.fov;
    const near = cameraNode ? motionNumberProp(cameraNode, 'near', camera.near) : camera.near;
    const rawFar = cameraNode ? motionNumberProp(cameraNode, 'far', camera.far) : camera.far;
    const far = hasWorld ? Math.max(4000, rawFar) : rawFar;
    // The lens zoom lives on the node; the `zoom` argument is the editor's
    // viewport zoom. Naming the local value `zoom` shadowed the option, so the
    // viewport control did nothing and the lens zoom was applied twice.
    const lensZoom = cameraNode ? motionNumberProp(cameraNode, 'zoom', 1) : 1;
    camera.fov = fov;
    camera.near = near;
    camera.far = far;
    camera.zoom = lensZoom;
    const projection = `${fov}:${near}:${far}:${lensZoom}`;
    if (!cachedProjection || cachedProjection.current !== projection) {
      camera.updateProjectionMatrix();
      if (cachedProjection) cachedProjection.current = projection;
    }

    // The aim target must be resolved after transforms were written above: it
    // reads the target's world matrix, which the node loop just moved.
    const aimTarget = cameraNode ? resolveAimTarget(cameraNode, groups) : null;
    applyCameraPose({ camera, node: cameraNode, viewMode, zoom, time, aimTarget });

    // The composer runs at a later `useFrame` priority and reads this snapshot
    // instead of re-evaluating the timeline. One frame, one evaluation.
    camera.userData.motionRig = {
      node: cameraNode ?? null,
      aimTarget,
      focusDistance: resolveFocusDistance(cameraNode, aimTarget, camera),
    };
  }
}
