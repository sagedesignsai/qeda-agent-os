/**
 * lib/motion/worldbuilder/glb-writer.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Packs compiled Worldbuilder meshes into valid binary glTF 2.0 (.glb) buffers
 * via `@gltf-transform/core`, and generates lightweight starter GLB kit assets
 * (suburban houses, apartments, commercial blocks, trees, vehicles, pedestrians).
 */

import { Document, NodeIO } from '@gltf-transform/core';

import type { CompiledMeshData } from './types';

const io = new NodeIO();

/** Write one or more `CompiledMeshData` primitives into a single binary GLB buffer. */
export async function encodeMeshesToGlb(meshes: readonly CompiledMeshData[]): Promise<Uint8Array> {
  const doc = new Document();
  const buffer = doc.createBuffer('worldbuilder');
  const scene = doc.createScene('World');

  for (const data of meshes) {
    if (data.positions.length === 0 || data.indices.length === 0) continue;

    const material = doc
      .createMaterial(data.name)
      .setBaseColorFactor(data.baseColorFactor)
      .setRoughnessFactor(data.roughnessFactor)
      .setMetallicFactor(data.metallicFactor)
      .setDoubleSided(true);

    const primitive = doc
      .createPrimitive()
      .setMaterial(material)
      .setAttribute(
        'POSITION',
        doc.createAccessor().setType('VEC3').setArray(new Float32Array(data.positions)).setBuffer(buffer),
      )
      .setAttribute(
        'NORMAL',
        doc.createAccessor().setType('VEC3').setArray(new Float32Array(data.normals)).setBuffer(buffer),
      )
      .setAttribute(
        'TEXCOORD_0',
        doc.createAccessor().setType('VEC2').setArray(new Float32Array(data.uvs)).setBuffer(buffer),
      )
      .setIndices(
        doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(data.indices)).setBuffer(buffer),
      );

    if (data.colors && data.colors.length === data.positions.length) {
      primitive.setAttribute(
        'COLOR_0',
        doc.createAccessor().setType('VEC3').setArray(new Float32Array(data.colors)).setBuffer(buffer),
      );
    }

    const mesh = doc.createMesh(data.name).addPrimitive(primitive);
    const node = doc.createNode(data.name).setMesh(mesh);
    scene.addChild(node);
  }

  return io.writeBinary(doc);
}

/** Simple geometry accumulator for starter low-poly GLB assets centered at y=0 base. */
class StarterGeoBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];

  addBox(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
  ): void {
    const hw = w * 0.5;
    const hh = h * 0.5;
    const hd = d * 0.5;
    const faces: Array<{ n: [number, number, number]; verts: Array<[number, number, number]> }> = [
      { n: [0, 0, 1], verts: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },
      { n: [0, 0, -1], verts: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]] },
      { n: [1, 0, 0], verts: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]] },
      { n: [-1, 0, 0], verts: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] },
      { n: [0, 1, 0], verts: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]] },
      { n: [0, -1, 0], verts: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] },
    ];
    for (const face of faces) {
      const base = this.pos.length / 3;
      for (const [vx, vy, vz] of face.verts) {
        this.pos.push(cx + vx, cy + vy, cz + vz);
        this.nrm.push(...face.n);
      }
      this.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  addGableRoof(cx: number, baseY: number, cz: number, w: number, ridgeH: number, d: number): void {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const topY = baseY + ridgeH;

    const addTri = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
    ) => {
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nx = ab[1] * ac[2] - ab[2] * ac[1];
      const ny = ab[2] * ac[0] - ab[0] * ac[2];
      const nz = ab[0] * ac[1] - ab[1] * ac[0];
      const len = Math.hypot(nx, ny, nz) || 1;
      const base = this.pos.length / 3;
      this.pos.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i += 1) this.nrm.push(nx / len, ny / len, nz / len);
      this.uv.push(0, 0, 1, 0, 0.5, 1);
      this.idx.push(base, base + 1, base + 2);
    };

    const addQuad = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      dPt: [number, number, number],
    ) => {
      addTri(a, b, c);
      addTri(a, c, dPt);
    };

    // Ridge runs along X
    addQuad([cx - hw, baseY, cz + hd], [cx + hw, baseY, cz + hd], [cx + hw, topY, cz], [cx - hw, topY, cz]);
    addQuad([cx + hw, baseY, cz - hd], [cx - hw, baseY, cz - hd], [cx - hw, topY, cz], [cx + hw, topY, cz]);
    addTri([cx - hw, baseY, cz - hd], [cx - hw, baseY, cz + hd], [cx - hw, topY, cz]);
    addTri([cx + hw, baseY, cz + hd], [cx + hw, baseY, cz - hd], [cx + hw, topY, cz]);
  }

  toCompiled(
    name: string,
    baseColorFactor: [number, number, number, number],
    roughnessFactor = 0.82,
    metallicFactor = 0.05,
  ): CompiledMeshData {
    return {
      name,
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(this.uv),
      indices: new Uint32Array(this.idx),
      baseColorFactor,
      roughnessFactor,
      metallicFactor,
    };
  }
}

export type StarterKitAssetId =
  | 'starter-house-gable'
  | 'starter-house-hip'
  | 'starter-apartment-midrise'
  | 'starter-commercial-pavilion'
  | 'starter-tree-broadleaf'
  | 'starter-car-sedan'
  | 'starter-pedestrian';

export async function generateStarterKitGlb(id: StarterKitAssetId): Promise<Uint8Array> {
  const parts: CompiledMeshData[] = [];

  if (id === 'starter-house-gable') {
    const walls = new StarterGeoBuilder();
    walls.addBox(0, 1.8, 0, 9.6, 3.6, 7.6);
    const roof = new StarterGeoBuilder();
    roof.addGableRoof(0, 3.6, 0, 10.2, 2.2, 8.2);
    parts.push(
      walls.toCompiled('Walls', [0.92, 0.88, 0.82, 1], 0.88),
      roof.toCompiled('Roof', [0.68, 0.32, 0.22, 1], 0.78),
    );
  } else if (id === 'starter-house-hip') {
    const walls = new StarterGeoBuilder();
    walls.addBox(0, 1.7, 0, 9.4, 3.4, 7.4);
    walls.addBox(2.2, 1.4, 2.8, 3.8, 2.8, 2.2);
    const roof = new StarterGeoBuilder();
    roof.addGableRoof(0, 3.4, 0, 10.0, 1.9, 8.0);
    parts.push(
      walls.toCompiled('Walls', [0.89, 0.85, 0.79, 1], 0.88),
      roof.toCompiled('Roof', [0.34, 0.36, 0.40, 1], 0.75),
    );
  } else if (id === 'starter-apartment-midrise') {
    const body = new StarterGeoBuilder();
    body.addBox(0, 7.5, 0, 21.0, 15.0, 13.0);
    const trim = new StarterGeoBuilder();
    trim.addBox(0, 15.3, 0, 21.6, 0.6, 13.6);
    parts.push(
      body.toCompiled('Facade', [0.82, 0.83, 0.85, 1], 0.82),
      trim.toCompiled('Parapet', [0.28, 0.30, 0.34, 1], 0.7),
    );
  } else if (id === 'starter-commercial-pavilion') {
    const body = new StarterGeoBuilder();
    body.addBox(0, 3.8, 0, 17.5, 7.6, 13.0);
    const canopy = new StarterGeoBuilder();
    canopy.addBox(0, 3.2, 7.2, 14.0, 0.35, 2.4);
    parts.push(
      body.toCompiled('Body', [0.62, 0.65, 0.69, 1], 0.72, 0.1),
      canopy.toCompiled('Canopy', [0.22, 0.24, 0.28, 1], 0.5, 0.35),
    );
  } else if (id === 'starter-tree-broadleaf') {
    const trunk = new StarterGeoBuilder();
    trunk.addBox(0, 1.4, 0, 0.45, 2.8, 0.45);
    const canopy = new StarterGeoBuilder();
    canopy.addBox(0, 4.1, 0, 3.2, 3.0, 3.2);
    canopy.addBox(0, 5.8, 0, 2.1, 1.4, 2.1);
    parts.push(
      trunk.toCompiled('Trunk', [0.38, 0.26, 0.17, 1], 0.95),
      canopy.toCompiled('Canopy', [0.34, 0.58, 0.26, 1], 0.88),
    );
  } else if (id === 'starter-car-sedan') {
    const body = new StarterGeoBuilder();
    body.addBox(0, 0.55, 0, 4.3, 0.75, 1.85);
    const cabin = new StarterGeoBuilder();
    cabin.addBox(-0.2, 1.15, 0, 2.1, 0.55, 1.55);
    parts.push(
      body.toCompiled('Chassis', [0.76, 0.79, 0.84, 1], 0.32, 0.65),
      cabin.toCompiled('Cabin', [0.16, 0.20, 0.26, 1], 0.18, 0.2),
    );
  } else {
    const legs = new StarterGeoBuilder();
    legs.addBox(0, 0.45, 0, 0.34, 0.9, 0.24);
    const torso = new StarterGeoBuilder();
    torso.addBox(0, 1.2, 0, 0.42, 0.65, 0.26);
    torso.addBox(0, 1.72, 0, 0.24, 0.26, 0.24);
    parts.push(
      legs.toCompiled('Trousers', [0.22, 0.25, 0.32, 1], 0.88),
      torso.toCompiled('Jacket', [0.72, 0.76, 0.82, 1], 0.85),
    );
  }

  return encodeMeshesToGlb(parts);
}
