/**
 * components/motion/scene/MotionSceneCanvas.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * R3F host for Motion's renderer-neutral document graph. It evaluates the
 * document at the shared playback clock and binds node transforms to Three.js.
 */

import { useEffect, useMemo, useRef } from 'react';
import type { ComponentRef, MutableRefObject } from 'react';
import { OrbitControls, TransformControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Color, MOUSE, SRGBColorSpace, Vector3 } from 'three';
import type { Group, Object3D } from 'three';

type OrbitControlsHandle = ComponentRef<typeof OrbitControls>;
type TransformControlsHandle = ComponentRef<typeof TransformControls>;

import {
  getMotionThreeRenderer,
  MissingRenderer,
} from '@/components/motion/scene/MotionNodeRenderers';
import { MotionWorldBinding } from '@/components/motion/scene/MotionWorldBinding';
import { MotionLookComposer } from '@/components/motion/scene/MotionLookComposer';
import { resolveSceneWorld } from '@/lib/motion/environment';
import { isMotionLookContainerNode, isMotionLookNode } from '@/lib/motion/look';
import {
  applyMotionFrame,
  motionNumberProp,
  type MotionCameraView,
} from '@/components/motion/scene/motion-frame-binding';
import { subscribeMotionFrameClock } from '@/components/motion/scene/motion-frame-clock';
import type { MotionDocument, MotionNode } from '@/lib/motion/types';
import type { PlaybackClock } from '@/lib/timeline/clock';

export type { MotionCameraView } from '@/components/motion/scene/motion-frame-binding';
export type MotionStageColor = string;
export type MotionTransformMode = 'translate' | 'rotate' | 'scale';

type MotionSceneCanvasProps = {
  doc: MotionDocument;
  clock: PlaybackClock;
  viewMode: MotionCameraView;
  stageColor: MotionStageColor;
  gridVisible: boolean;
  zoom: number;
  selectedNodeId?: string;
  onSelectNode?: (
    nodeId: string | null,
    modifiers?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => void;
  onTransformNode?: (nodeId: string, transform: MotionNode['transform']) => void;
  /** Transform gizmo mode for selected nodes */
  transformMode?: MotionTransformMode;
  dpr?: number;
  preserveDrawingBuffer?: boolean;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
  /** Called after the first successful frame render. */
  onReady?: () => void;
};

function indexNodes(nodes: MotionNode[]): Map<string | null, MotionNode[]> {
  const ids = new Set(nodes.map((node) => node.id));
  const children = new Map<string | null, MotionNode[]>();
  for (const node of nodes) {
    // Mirror the scene panel: an orphan is shown at the root rather than vanishing.
    const parentId = node.parentId && ids.has(node.parentId) ? node.parentId : null;
    const siblings = children.get(parentId) ?? [];
    siblings.push(node);
    children.set(parentId, siblings);
  }
  return children;
}

function DocumentNode({
  node,
  doc,
  clock,
  childrenByParent,
  groups,
  selectedNodeId,
  onSelectNode,
  onTransformNode,
  transformControlsRef,
  transformMode,
  transformingRef,
  viewMode,
}: {
  node: MotionNode;
  /** Passed to renderers so they resolve assets from the document on screen. */
  doc: MotionDocument;
  /** The running playhead, so media bindings can lock video to it. */
  clock: PlaybackClock;
  childrenByParent: Map<string | null, MotionNode[]>;
  groups: Map<string, Group>;
  selectedNodeId?: string;
  onSelectNode?: (
    nodeId: string | null,
    modifiers?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => void;
  onTransformNode?: (nodeId: string, transform: MotionNode['transform']) => void;
  transformControlsRef: MutableRefObject<TransformControlsHandle | null>;
  transformMode: MotionTransformMode;
  transformingRef: MutableRefObject<boolean>;
  viewMode: MotionCameraView;
}) {
  const Renderer = getMotionThreeRenderer(node.type) ?? MissingRenderer;
  const childNodes = childrenByParent.get(node.id) ?? [];
  const isPlayView = viewMode === 'play';
  const groupRef = useRef<Group | null>(null);

  const group = (
    <group
      ref={(group) => {
        if (group) {
          group.userData.motionNodeId = node.id;
          groups.set(node.id, group);
          groupRef.current = group;
        } else {
          groups.delete(node.id);
          groupRef.current = null;
        }
      }}
      name={node.name}
      position={node.transform.position}
      rotation={node.transform.rotation}
      scale={node.transform.scale}
      visible={node.visible}
      onPointerDown={(event) => {
        if (isPlayView) return;
        event.stopPropagation();
        if (!node.visible) return;
        if (
          event.intersections.some(({ object }) => {
            let current: Object3D | null = object;
            while (current) {
              if (current === transformControlsRef.current) return true;
              current = current.parent;
            }
            return false;
          })
        ) return;
        if (!node.locked) {
          const native = event.nativeEvent;
          onSelectNode?.(node.id, {
            shiftKey: native.shiftKey,
            ctrlKey: native.ctrlKey,
            metaKey: native.metaKey,
          });
        }
      }}
    >
      <Renderer node={node} document={doc} clock={clock} />
      {childNodes.map((child) => (
        <DocumentNode
          key={child.id}
          node={child}
          doc={doc}
          clock={clock}
          childrenByParent={childrenByParent}
          groups={groups}
          selectedNodeId={selectedNodeId}
          onSelectNode={onSelectNode}
          onTransformNode={onTransformNode}
          transformControlsRef={transformControlsRef}
          transformMode={transformMode}
          transformingRef={transformingRef}
          viewMode={viewMode}
        />
      ))}
    </group>
  );
  if (isPlayView || !node.visible || selectedNodeId !== node.id || node.locked || node.type.startsWith('camera.') || node.type.startsWith('world.')) return group;
  return (
    <TransformControls
      ref={transformControlsRef}
      object={groupRef}
      mode={transformMode}
      onMouseDown={() => { transformingRef.current = true; }}
      onMouseUp={() => {
        transformingRef.current = false;
        const object = groups.get(node.id);
        if (!object) return;
        onTransformNode?.(node.id, {
          position: [object.position.x, object.position.y, object.position.z],
          rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
          scale: [object.scale.x, object.scale.y, object.scale.z],
        });
      }}
    >
      {group}
    </TransformControls>
  );
}

function MotionFrameDriver({
  doc,
  clock,
  viewMode,
  zoom,
  groups,
  transformingRef,
  selectedNodeId,
}: {
  doc: MotionDocument;
  clock: PlaybackClock;
  viewMode: MotionCameraView;
  zoom: number;
  groups: Map<string, Group>;
  transformingRef: MutableRefObject<boolean>;
  selectedNodeId?: string;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const lastProjection = useRef<string | null>(null);
  const initialized = useRef(false);

  useEffect(
    () => subscribeMotionFrameClock(clock, invalidate),
    [clock, invalidate],
  );

  // In R3F demand mode, `useFrame` only runs after `invalidate()` is called.
  // The clock subscription fires `invalidate()` on tick, but the very first
  // frame must be triggered manually — and only after `useFrame` has registered
  // in the current commit.  A zero-timeout ensures the microtask queue has
  // flushed so `useFrame` is guaranteed to be present.
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const id = setTimeout(() => invalidate(), 0);
    return () => clearTimeout(id);
  }, [invalidate]);

  useEffect(() => {
    invalidate();
  }, [doc, invalidate, viewMode, zoom]);

  useFrame(() => {
    applyMotionFrame({
      doc,
      time: clock.getTime(),
      groups,
      scene,
      camera,
      viewMode,
      zoom,
      writeTransforms: !transformingRef.current,
      selectedNodeId,
      cachedProjection: lastProjection,
    });
  });

  return null;
}

function DocumentScene({
  doc,
  clock,
  viewMode,
  zoom,
  selectedNodeId,
  onSelectNode,
  onTransformNode,
  transformMode = 'translate',
}: {
  doc: MotionDocument;
  clock: PlaybackClock;
  viewMode: MotionCameraView;
  zoom: number;
  selectedNodeId?: string;
  onSelectNode?: (
    nodeId: string | null,
    modifiers?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => void;
  onTransformNode?: (nodeId: string, transform: MotionNode['transform']) => void;
  transformMode?: MotionTransformMode;
}) {
  const groups = useMemo(() => new Map<string, Group>(), []);
  const transformingRef = useRef(false);
  const transformControlsRef = useRef<TransformControlsHandle | null>(null);
  // Look nodes are data, not geometry: they feed the composer and must never
  // reach the renderer lookup (which would draw a "missing node" placeholder).
  const sceneNodes = useMemo(
    () => doc.scene.nodes.filter(
      (node) => !isMotionLookNode(node.type) && !isMotionLookContainerNode(node.type),
    ),
    [doc.scene.nodes],
  );
  const childrenByParent = useMemo(() => indexNodes(sceneNodes), [sceneNodes]);
  const rootNodes = childrenByParent.get(null) ?? [];

  return (
    <>
      {rootNodes.map((node) => (
        <DocumentNode
          key={node.id}
          node={node}
          doc={doc}
          clock={clock}
          childrenByParent={childrenByParent}
          groups={groups}
          selectedNodeId={selectedNodeId}
          onSelectNode={onSelectNode}
          onTransformNode={onTransformNode}
          transformControlsRef={transformControlsRef}
          transformMode={transformMode}
          transformingRef={transformingRef}
          viewMode={viewMode}
        />
      ))}

      <MotionFrameDriver
        doc={doc}
        clock={clock}
        viewMode={viewMode}
        zoom={zoom}
        groups={groups}
        transformingRef={transformingRef}
        selectedNodeId={selectedNodeId}
      />
    </>
  );
}

export function MotionSceneCanvas({
  doc,
  clock,
  viewMode,
  stageColor,
  gridVisible,
  zoom,
  selectedNodeId,
  onSelectNode,
  onTransformNode,
  transformMode = 'translate',
  dpr = 1.75,
  preserveDrawingBuffer = false,
  onCanvasReady,
  onReady,
}: MotionSceneCanvasProps) {
  const readyCalled = useRef(false);
  // The world is document state, not editor chrome: both this canvas and the
  // export window resolve it the same way, so the preview is what renders.
  const activeScene =
    doc.scenes.find((scene) => scene.id === doc.activeSceneId) ?? doc.scenes[0];
  const world = resolveSceneWorld(activeScene, doc.assets, doc.meta.id);
  // The composer only mounts when the document actually asks for a look (or a
  // camera asks for depth of field). Zero-fx documents keep the plain renderer
  // path, pixel for pixel.
  const hasLook =
    doc.scene.nodes.some((node) => isMotionLookNode(node.type)) ||
    doc.scene.nodes.some((node) => node.type.startsWith('camera.') && node.props.dofEnabled === true);
  const hasWorld = doc.scene.nodes.some((node) => node.type.startsWith('world.'));
  const hasOrbit = viewMode === 'editorial' || viewMode === 'play';
  const controlsRef = useRef<OrbitControlsHandle | null>(null);
  return (
    <Canvas
      aria-label="Three-dimensional Motion document scene"
      camera={{ position: [3.7, 2.7, 5.1], fov: 34, near: 0.1, far: hasWorld ? 4000 : 60 }}
      dpr={dpr}
      frameloop="demand"
      shadows
      gl={{ antialias: true, alpha: true, preserveDrawingBuffer }}
      fallback={
        <div
          role="status"
          className="flex h-full items-center justify-center px-6 text-center text-xs text-muted-foreground"
        >
          WebGL is unavailable. Enable hardware acceleration to preview the scene.
        </div>
      }
      onCreated={({ gl }) => {
        gl.outputColorSpace = SRGBColorSpace;
        // Transparent scenes need a canvas that can actually be transparent;
        // the world binding sets the real clear alpha for this document.
        gl.setClearAlpha(1);
        onCanvasReady?.(gl.domElement);
      }}
      onPointerMissed={() => {
        if (viewMode === 'editorial') onSelectNode?.(null);
      }}
    >
      {hasOrbit && (
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          dampingFactor={0.08}
          minDistance={1}
          maxDistance={hasWorld ? 1600 : 30}
          maxPolarAngle={viewMode === 'play' && hasWorld ? Math.PI * 0.48 : Math.PI}
          target={[0, 0, 0]}
          mouseButtons={
            viewMode === 'play'
              ? { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }
              : { MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN }
          }
        />
      )}
      <WorldHotspotCameraDriver controlsRef={controlsRef} viewMode={viewMode} />
      {!hasWorld && <MotionWorldBinding world={world} fallbackColor={stageColor} />}
      {gridVisible && !hasWorld && (
        <gridHelper
          args={[16, 32, new Color('#50596b'), new Color('#353c49')]}
          position={[0, -1.54, 0]}
        />
      )}
      <DocumentScene doc={doc} clock={clock} viewMode={viewMode} zoom={zoom} selectedNodeId={selectedNodeId} onSelectNode={onSelectNode} onTransformNode={onTransformNode} transformMode={transformMode} />
      {hasLook && <MotionLookComposer doc={doc} clock={clock} />}
      <MotionReadySignal onReady={onReady} readyCalled={readyCalled} />
    </Canvas>
  );
}

function WorldHotspotCameraDriver({
  controlsRef,
  viewMode,
}: {
  controlsRef: MutableRefObject<OrbitControlsHandle | null>;
  viewMode: MotionCameraView;
}) {
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  const goalRef = useRef<{ pos: Vector3; target: Vector3 } | null>(null);

  useEffect(() => {
    const onHotspot = (event: Event) => {
      const detail = (event as CustomEvent<{
        cameraPosition?: [number, number, number];
        cameraTarget?: [number, number, number];
      }>).detail;
      if (!detail?.cameraPosition || !detail?.cameraTarget) return;
      goalRef.current = {
        pos: new Vector3(...detail.cameraPosition),
        target: new Vector3(...detail.cameraTarget),
      };
      invalidate();
    };
    window.addEventListener('motion:world-hotspot', onHotspot);
    return () => window.removeEventListener('motion:world-hotspot', onHotspot);
  }, [invalidate]);

  useFrame((_state, delta) => {
    const goal = goalRef.current;
    if (!goal || (viewMode !== 'play' && viewMode !== 'editorial')) return;
    const step = Math.min(1, delta * 4.5);
    camera.position.lerp(goal.pos, step);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(goal.target, step);
      controlsRef.current.update();
    } else {
      camera.lookAt(goal.target);
    }
    if (camera.position.distanceTo(goal.pos) < 0.25) {
      camera.position.copy(goal.pos);
      if (controlsRef.current) {
        controlsRef.current.target.copy(goal.target);
        controlsRef.current.update();
      }
      goalRef.current = null;
    } else {
      invalidate();
    }
  });

  return null;
}

function MotionReadySignal({ onReady, readyCalled }: { onReady?: () => void; readyCalled: MutableRefObject<boolean> }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (readyCalled.current) return;
    readyCalled.current = true;
    // Signal ready after the first frame has been invalidated and rendered
    const id = setTimeout(() => onReady?.(), 100);
    return () => clearTimeout(id);
  }, [onReady, readyCalled, invalidate]);
  return null;
}
