/**
 * components/motion/scene/nodes/world.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Three.js / R3F renderers for Worldbuilder nodes:
 *   - world.terrain / world.roads: compiled GLB meshes
 *   - world.instanced-props: GPU-instanced GLB pools (houses, apartments, trees)
 *   - world.traffic-spline: clock-driven InstancedMesh traffic & pedestrians
 *   - world.sky: time-of-day physical sky, sun shadow frustum, and night fill
 *   - world.hotspot: 3D landmark pin + interactive Play Mode click trigger
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Html, Sky } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import {
  CatmullRomCurve3,
  Color,
  Euler,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { trackMotionAsset } from '../../../../../lib/motion/asset-readiness';
import { motionAssetUrl } from '../../../../../lib/motion/assets';
import { createMotionGltfLoader } from '../../../../../lib/motion/gltf-loader';
import type { MotionDocument, MotionNode } from '../../../../../lib/motion/types';
import type { WorldPropInstance, WorldSplinePath } from '@qeda/ipc-contracts';

import type { MotionThreeNodeRendererProps } from '../renderer-registry';
import { boolProp, numberProp, stringProp } from './helpers';
import { MissingAssetRenderer } from './placeholders';

type ExtractedPart = {
  geometry: BufferGeometry;
  material: Material | Material[];
  localMatrix: Matrix4;
};

const worldModelCache = new Map<string, Promise<GLTF>>();

function loadWorldGlb(url: string): Promise<GLTF> {
  const existing = worldModelCache.get(url);
  if (existing) return existing;
  const pending = trackMotionAsset(
    createMotionGltfLoader().then(
      (loader) =>
        new Promise<GLTF>((resolve, reject) => {
          loader.load(url, resolve, undefined, (err) => {
            reject(err instanceof Error ? err : new Error(String(err)));
          });
        }),
    ),
  );
  worldModelCache.set(url, pending);
  pending.catch(() => worldModelCache.delete(url));
  return pending;
}

function extractParts(scene: Object3D): ExtractedPart[] {
  scene.updateMatrixWorld(true);
  const parts: ExtractedPart[] = [];
  scene.traverse((child) => {
    if ((child as Mesh).isMesh) {
      const mesh = child as Mesh;
      parts.push({
        geometry: mesh.geometry,
        material: mesh.material,
        localMatrix: mesh.matrixWorld.clone(),
      });
    }
  });
  return parts;
}

function useLoadedGlb(document: MotionDocument, assetId: string) {
  const asset = document.assets.find((a) => a.id === assetId);
  const url = asset && asset.hash !== 'builtin' ? motionAssetUrl(document.meta.id, asset.id) : null;
  const [gltf, setGltf] = useState<GLTF | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!url) {
      setGltf(null);
      setFailed(Boolean(assetId));
      return;
    }
    let cancelled = false;
    setFailed(false);
    loadWorldGlb(url)
      .then((loaded) => {
        if (!cancelled) setGltf(loaded);
      })
      .catch(() => {
        if (!cancelled) {
          setGltf(null);
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [url, assetId]);

  return { gltf, failed, hasAsset: Boolean(asset) };
}

function WorldGlbMeshRenderer({
  node,
  document,
  castShadowDefault,
}: {
  node: MotionNode;
  document: MotionDocument;
  castShadowDefault: boolean;
}) {
  const assetId = stringProp(node, 'assetId', '');
  const castShadow = boolProp(node, 'castShadow', castShadowDefault);
  const receiveShadow = boolProp(node, 'receiveShadow', true);
  const { gltf, failed } = useLoadedGlb(document, assetId);

  const cloned = useMemo(() => {
    if (!gltf) return null;
    const root = gltf.scene.clone(true);
    root.traverse((obj) => {
      if ((obj as Mesh).isMesh) {
        obj.castShadow = castShadow;
        obj.receiveShadow = receiveShadow;
      }
    });
    return root;
  }, [gltf, castShadow, receiveShadow]);

  if (!assetId) return null;
  if (failed) return <MissingAssetRenderer node={node} />;
  if (!cloned) return null;
  return <primitive object={cloned} />;
}

export function WorldTerrainRenderer({ node, document }: MotionThreeNodeRendererProps) {
  return <WorldGlbMeshRenderer node={node} document={document} castShadowDefault={false} />;
}

export function WorldRoadsRenderer({ node, document }: MotionThreeNodeRendererProps) {
  return <WorldGlbMeshRenderer node={node} document={document} castShadowDefault={false} />;
}

function InstancedPoolGroup({
  parts,
  instances,
  castShadow,
  receiveShadow,
}: {
  parts: ExtractedPart[];
  instances: WorldPropInstance[];
  castShadow: boolean;
  receiveShadow: boolean;
}) {
  const meshRefs = useRef<Array<InstancedMesh | null>>([]);

  useEffect(() => {
    if (instances.length === 0) return;
    const dummyPos = new Vector3();
    const dummyEuler = new Euler();
    const dummyQuat = new Quaternion();
    const dummyScale = new Vector3();
    const instMat = new Matrix4();
    const finalMat = new Matrix4();
    const color = new Color();

    parts.forEach((part, pIdx) => {
      const inst = meshRefs.current[pIdx];
      if (!inst) return;
      for (let i = 0; i < instances.length; i += 1) {
        const item = instances[i];
        dummyPos.set(item.x, item.y, item.z);
        dummyEuler.set(0, item.ry, 0);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(item.sx, item.sy, item.sz);
        instMat.compose(dummyPos, dummyQuat, dummyScale);
        finalMat.multiplyMatrices(instMat, part.localMatrix);
        inst.setMatrixAt(i, finalMat);

        if (item.tint) {
          color.set(item.tint);
          inst.setColorAt(i, color);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
    });
  }, [parts, instances]);

  if (instances.length === 0) return null;
  return (
    <>
      {parts.map((part, idx) => (
        <instancedMesh
          key={idx}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          args={[part.geometry, part.material, instances.length]}
          castShadow={castShadow}
          receiveShadow={receiveShadow}
          frustumCulled={false}
        />
      ))}
    </>
  );
}

export function WorldInstancedPropsRenderer({ node, document }: MotionThreeNodeRendererProps) {
  const poolAssetIds = Array.isArray(node.props.poolAssetIds)
    ? (node.props.poolAssetIds as string[])
    : [];
  const instances = Array.isArray(node.props.instances)
    ? (node.props.instances as WorldPropInstance[])
    : [];
  const castShadow = boolProp(node, 'castShadow', true);
  const receiveShadow = boolProp(node, 'receiveShadow', true);

  const [variantParts, setVariantParts] = useState<ExtractedPart[][]>([]);

  const poolKey = poolAssetIds.join('|');
  useEffect(() => {
    let cancelled = false;
    if (poolAssetIds.length === 0) {
      setVariantParts([]);
      return;
    }

    Promise.all(
      poolAssetIds.map(async (id) => {
        const asset = document.assets.find((a) => a.id === id);
        if (!asset || asset.hash === 'builtin') return [];
        try {
          const gltf = await loadWorldGlb(motionAssetUrl(document.meta.id, asset.id));
          return extractParts(gltf.scene);
        } catch {
          return [];
        }
      }),
    ).then((loaded) => {
      if (!cancelled) setVariantParts(loaded);
    });

    return () => {
      cancelled = true;
    };
  }, [poolKey, document.meta.id, document.assets]);

  const grouped = useMemo(() => {
    if (variantParts.length === 0) return [];
    const buckets: WorldPropInstance[][] = variantParts.map(() => []);
    for (const item of instances) {
      const idx = Math.abs(item.variant) % variantParts.length;
      buckets[idx].push(item);
    }
    return buckets;
  }, [variantParts, instances]);

  return (
    <group>
      {variantParts.map((parts, idx) =>
        parts.length > 0 && grouped[idx]?.length ? (
          <InstancedPoolGroup
            key={idx}
            parts={parts}
            instances={grouped[idx]}
            castShadow={castShadow}
            receiveShadow={receiveShadow}
          />
        ) : null,
      )}
    </group>
  );
}

export function WorldTrafficSplineRenderer({ node, document, clock }: MotionThreeNodeRendererProps) {
  const poolAssetIds = Array.isArray(node.props.poolAssetIds)
    ? (node.props.poolAssetIds as string[])
    : [];
  const splines = Array.isArray(node.props.splines)
    ? (node.props.splines as WorldSplinePath[])
    : [];
  const speedScale = numberProp(node, 'speedScale', 1);
  const timeOffset = numberProp(node, 'timeOffset', 0);

  const [parts, setParts] = useState<ExtractedPart[]>([]);
  const meshRefs = useRef<Array<InstancedMesh | null>>([]);
  const partsPerAsset = useRef<Map<string, ExtractedPart[]>>(new Map());

  useEffect(() => {
    let cancelled = false;
    
    // Load all pool assets, not just the first one
    const loadAllAssets = async () => {
      const allParts: ExtractedPart[] = [];
      partsPerAsset.current.clear();
      
      for (const assetId of poolAssetIds) {
        try {
          const asset = document.assets.find((a) => a.id === assetId);
          if (!asset || asset.hash === 'builtin') continue;
          const gltf = await loadWorldGlb(motionAssetUrl(document.meta.id, asset.id));
          const extracted = extractParts(gltf.scene);
          partsPerAsset.current.set(assetId, extracted);
          allParts.push(...extracted);
        } catch {
          // Skip assets that fail to load
        }
      }
      
      if (!cancelled) setParts(allParts);
    };

    if (poolAssetIds.length === 0) {
      setParts([]);
      return;
    }

    void loadAllAssets();
    return () => {
      cancelled = true;
    };
  }, [poolAssetIds.join('|'), document.meta.id, document.assets]);

  const compiledSplines = useMemo(() => {
    return splines
      .filter((s) => s.points.length >= 2)
      .map((s) => {
        const curve = new CatmullRomCurve3(
          s.points.map((p) => new Vector3(p[0], p[1], p[2])),
          s.closed,
        );
        const length = Math.max(1, curve.getLength());
        return { ...s, curve, length };
      });
  }, [splines]);

  const totalAgents = useMemo(
    () => compiledSplines.reduce((sum, s) => sum + Math.max(1, s.count), 0),
    [compiledSplines],
  );

  useFrame(() => {
    if (parts.length === 0 || totalAgents === 0) return;
    const t = clock.getTime() * speedScale + timeOffset;
    const pos = new Vector3();
    const tan = new Vector3();
    const quat = new Quaternion();
    const scale = new Vector3(1, 1, 1);
    const euler = new Euler();
    const instMat = new Matrix4();
    const finalMat = new Matrix4();

    // Distribute agents across loaded variants
    let globalAgentIdx = 0;
    parts.forEach((part, pIdx) => {
      const inst = meshRefs.current[pIdx];
      if (!inst) return;
      let instanceCount = 0;

      for (const spline of compiledSplines) {
        const count = Math.max(1, spline.count);
        for (let i = 0; i < count; i += 1) {
          // Cycle through variants so agents on same spline use different models
          const variantIdx = globalAgentIdx % Math.max(1, poolAssetIds.length);
          if (variantIdx !== pIdx % Math.max(1, poolAssetIds.length)) {
            globalAgentIdx += 1;
            continue; // This part is for a different variant
          }

          const phase = i / count;
          const u = ((phase + (t * spline.speed) / spline.length) % 1 + 1) % 1;
          spline.curve.getPointAt(u, pos);
          spline.curve.getTangentAt(u, tan);
          // Starter vehicle faces +X, yaw around Y from tangent
          const yaw = -Math.atan2(tan.z, tan.x);
          euler.set(0, yaw, 0);
          quat.setFromEuler(euler);
          instMat.compose(pos, quat, scale);
          finalMat.multiplyMatrices(instMat, part.localMatrix);
          inst.setMatrixAt(instanceCount, finalMat);
          instanceCount += 1;
          globalAgentIdx += 1;
        }
      }
      inst.instanceMatrix.needsUpdate = true;
    });
  });

  if (parts.length === 0 || totalAgents === 0) return null;
  return (
    <group>
      {parts.map((part, idx) => (
        <instancedMesh
          key={idx}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          args={[part.geometry, part.material, totalAgents]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      ))}
    </group>
  );
}

export function WorldSkyRenderer({ node }: MotionThreeNodeRendererProps) {
  const timeOfDay = numberProp(node, 'timeOfDay', 15.5);
  const worldRadius = numberProp(node, 'worldRadius', 250);
  const peakSun = numberProp(node, 'sunIntensity', 2.4);
  const turbidity = numberProp(node, 'turbidity', 4.5);
  const nightFloodlights = boolProp(node, 'nightFloodlights', true);

  // Convert 6h..18h into sun elevation angle (peak at 12h)
  const dayAngle = ((timeOfDay - 6) / 12) * Math.PI;
  const sunElev = Math.sin(dayAngle);
  const sunAzimuth = -Math.cos(dayAngle);
  const isNight = sunElev < 0.04;
  const dayFactor = Math.max(0, Math.min(1, sunElev / 0.35));

  const sunDist = Math.max(120, worldRadius * 1.4);
  const sunPos: [number, number, number] = [
    sunAzimuth * sunDist * 0.7,
    Math.max(12, sunElev * sunDist),
    sunDist * 0.55,
  ];
  const shadowBound = Math.min(800, Math.max(80, worldRadius * 1.1));
  const sunColor =
    dayFactor < 0.35 ? '#ffb067' : dayFactor < 0.7 ? '#ffe5c4' : '#fff7eb';

  return (
    <group>
      {!isNight && (
        <Sky
          distance={450000}
          sunPosition={sunPos}
          turbidity={turbidity}
          rayleigh={dayFactor < 0.4 ? 2.5 : 1.2}
          mieCoefficient={0.005}
          mieDirectionalG={0.82}
        />
      )}
      <hemisphereLight
        args={[
          isNight ? '#1e2c4a' : '#b7d6ff',
          isNight ? '#10141c' : '#424938',
          isNight ? (nightFloodlights ? 0.65 : 0.25) : 0.45 + 0.35 * dayFactor,
        ]}
      />
      <directionalLight
        position={sunPos}
        intensity={isNight ? (nightFloodlights ? 0.55 : 0.15) : peakSun * Math.max(0.25, dayFactor)}
        color={isNight ? '#9ab6ff' : sunColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={10}
        shadow-camera-far={sunDist * 3}
        shadow-camera-left={-shadowBound}
        shadow-camera-right={shadowBound}
        shadow-camera-top={shadowBound}
        shadow-camera-bottom={-shadowBound}
        shadow-bias={-0.0005}
      />
    </group>
  );
}

export function WorldHotspotRenderer({ node }: MotionThreeNodeRendererProps) {
  const title = stringProp(node, 'title', node.name);
  const description = stringProp(node, 'description', '');
  const badgeColor = stringProp(node, 'badgeColor', '#3b82f6');
  const cameraPosition = Array.isArray(node.props.cameraPosition)
    ? (node.props.cameraPosition as [number, number, number])
    : ([25, 18, 25] as [number, number, number]);
  const cameraTarget = Array.isArray(node.props.cameraTarget)
    ? (node.props.cameraTarget as [number, number, number])
    : ([0, 0, 0] as [number, number, number]);

  const triggerFocus = () => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('motion:world-hotspot', {
        detail: {
          nodeId: node.id,
          title,
          description,
          cameraPosition,
          cameraTarget,
        },
      }),
    );
  };

  return (
    <group>
      <mesh position={[0, 0, 0]}>
        <sphereGeometry args={[0.9, 16, 16]} />
        <meshStandardMaterial color={badgeColor} emissive={badgeColor} emissiveIntensity={0.6} />
      </mesh>
      <mesh position={[0, -3, 0]}>
        <cylinderGeometry args={[0.12, 0.12, 6, 8]} />
        <meshStandardMaterial color={badgeColor} />
      </mesh>
      <Html center distanceFactor={60} style={{ pointerEvents: 'auto' }}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerFocus();
          }}
          className="rounded-full border border-white/30 bg-background/90 px-2.5 py-1 text-[11px] font-medium text-foreground shadow-lg backdrop-blur hover:bg-primary hover:text-primary-foreground whitespace-nowrap"
        >
          {title}
        </button>
      </Html>
    </group>
  );
}
