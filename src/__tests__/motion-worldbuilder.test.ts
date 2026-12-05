import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

import { NodeIO } from '@gltf-transform/core';

import { applyMotionOps } from '../lib/motion/ops';
import { validateMotionDocument } from '../lib/motion/schema';
import {
  buildGradedTerrain,
  compileParcelsAndProps,
  compileWorldScene,
  computeMinimumOrientedBox2D,
  createLocalProjection,
  generateStarterKitGlb,
  pointInPolygon2D,
  type GeoBBox,
  type WorldDemGrid,
  type WorldOsmDataset,
} from '../lib/motion/worldbuilder';
import { MotionAssetStore } from '../main/motion/asset-store';
import { MotionProjectStore } from '../main/motion/project-store';
import {
  decodeMapboxElevation,
  decodeRgbPng,
  decodeTerrariumElevation,
  parseGeoJsonDataset,
  parseOverpassDataset,
} from '../main/motion/worldbuilder/sources';
import { WorldbuilderService } from '../main/motion/worldbuilder/service';

function makeFakeIndex() {
  const rows = new Map<string, any>();
  return {
    list: () => [...rows.values()],
    get: (id: string) => rows.get(id) ?? null,
    upsert: (row: any) => {
      rows.set(row.id, row);
    },
    markMissing: () => {},
    delete: (id: string) => {
      rows.delete(id);
    },
  };
}

function makeTestPng(width: number, height: number, r: number, g: number, b: number): Uint8Array {
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + width * 3);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }
  const idat = deflateSync(raw);

  const chunk = (type: string, data: Buffer) => {
    const buf = Buffer.alloc(12 + data.length);
    buf.writeUInt32BE(data.length, 0);
    buf.write(type, 4, 4, 'ascii');
    data.copy(buf, 8);
    buf.writeUInt32BE(0, 8 + data.length);
    return buf;
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // depth
  ihdr[9] = 2; // RGB

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const SAMPLE_BBOX: GeoBBox = {
  south: -26.237,
  west: 27.941,
  north: -26.233,
  east: 27.946,
};

function makeSampleDataset(): WorldOsmDataset {
  return {
    roads: [
      {
        id: 'r1',
        name: 'Complex Boulevard',
        kind: 'primary',
        lanes: 4,
        points: [
          { lat: -26.2365, lon: 27.9412 },
          { lat: -26.2365, lon: 27.9458 },
        ],
      },
      {
        id: 'r2',
        name: 'Acacia Street',
        kind: 'residential',
        points: [
          { lat: -26.2340, lon: 27.9415 },
          { lat: -26.2340, lon: 27.9455 },
        ],
      },
    ],
    buildings: [
      // Inside Hero Parcel -> should be excluded
      {
        id: 'b_hero_old',
        kind: 'other',
        polygon: [
          { lat: -26.2356, lon: 27.9430 },
          { lat: -26.2356, lon: 27.9438 },
          { lat: -26.2350, lon: 27.9438 },
          { lat: -26.2350, lon: 27.9430 },
        ],
      },
      // Outside Hero Parcel -> instanced house
      {
        id: 'b_house_1',
        kind: 'residential',
        levels: 2,
        polygon: [
          { lat: -26.2335, lon: 27.9420 },
          { lat: -26.2335, lon: 27.94215 },
          { lat: -26.2336, lon: 27.94215 },
          { lat: -26.2336, lon: 27.9420 },
        ],
      },
    ],
    landuse: [
      {
        id: 'pool_1',
        kind: 'pool',
        polygon: [
          { lat: -26.2358, lon: 27.9445 },
          { lat: -26.2358, lon: 27.9448 },
          { lat: -26.2354, lon: 27.9448 },
          { lat: -26.2354, lon: 27.9445 },
        ],
      },
    ],
    trees: [{ id: 't1', point: { lat: -26.2342, lon: 27.9425 } }],
    pois: [
      {
        id: 'poi1',
        name: 'Athletics Track',
        category: 'sports',
        point: { lat: -26.2347, lon: 27.9435 },
      },
    ],
  };
}

describe('Motion Worldbuilder', () => {
  it('projects lat/lon to local meters centered at origin and recovers OBB orientation', () => {
    const proj = createLocalProjection(SAMPLE_BBOX);
    const [cx, cz] = proj.project(proj.origin);
    expect(Math.abs(cx)).toBeLessThan(1e-6);
    expect(Math.abs(cz)).toBeLessThan(1e-6);

    const back = proj.unproject([42, -18]);
    const [rx, rz] = proj.project(back);
    expect(rx).toBeCloseTo(42, 4);
    expect(rz).toBeCloseTo(-18, 4);

    // Rotated 12x6 rectangle by 30 deg
    const theta = (30 * Math.PI) / 180;
    const hw = 6;
    const hd = 3;
    const corners = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ].map(([u, v]): [number, number] => [
      10 + u * Math.cos(theta) - v * Math.sin(theta),
      -5 + u * Math.sin(theta) + v * Math.cos(theta),
    ]);
    const obb = computeMinimumOrientedBox2D(corners);
    expect(obb.center[0]).toBeCloseTo(10, 4);
    expect(obb.center[1]).toBeCloseTo(-5, 4);
    expect(obb.width).toBeCloseTo(12, 3);
    expect(obb.depth).toBeCloseTo(6, 3);
    expect(obb.rectangularity).toBeCloseTo(1, 3);
    expect(pointInPolygon2D([10, -5], corners)).toBe(true);
    expect(pointInPolygon2D([30, 30], corners)).toBe(false);
  });

  it('grades terrain with Hero Parcel pad flattening', () => {
    const proj = createLocalProjection(SAMPLE_BBOX);
    const dem: WorldDemGrid = {
      bbox: SAMPLE_BBOX,
      cols: 5,
      rows: 5,
      elevations: Array.from({ length: 25 }, (_, i) => 100 + (i % 5) * 4 + Math.floor(i / 5) * 3),
    };
    const heroPoly: Array<[number, number]> = [
      [-30, -30],
      [30, -30],
      [30, 30],
      [-30, 30],
    ];
    const terrain = buildGradedTerrain({
      projection: proj,
      dem,
      resolution: 32,
      heroParcel: heroPoly,
      flattenHeroParcel: true,
      heroParcelElevation: 12,
    });

    expect(terrain.sampler.sampleHeight(0, 0)).toBeCloseTo(12, 1);
    expect(terrain.sampler.sampleHeight(10, -10)).toBeCloseTo(12, 1);
    expect(terrain.mesh.positions.length).toBeGreaterThan(32 * 32 * 3);
  });

  it('excludes Hero Parcel buildings, replaces footprints, and synthesizes sparse residential lots', async () => {
    const dataset = makeSampleDataset();
    const heroParcel = [
      { lat: -26.2358, lon: 27.9428 },
      { lat: -26.2358, lon: 27.9440 },
      { lat: -26.2348, lon: 27.9440 },
      { lat: -26.2348, lon: 27.9428 },
    ];

    const compiled = await compileWorldScene(dataset, null, {
      bbox: SAMPLE_BBOX,
      heroParcel,
      flattenHeroParcel: true,
      synthesizeSparseLots: true,
      syntheticLotDensity: 0.8,
      foliageDensity: 0.7,
      trafficDensity: 0.8,
      seed: 42,
      pools: {
        residential: [{ assetId: 'ast_house_1', nominalSize: [10, 6, 8] }],
        foliage: [{ assetId: 'ast_tree_1', nominalSize: [3, 6, 3] }],
        vehicles: [{ assetId: 'ast_car_1', nominalSize: [4, 1.5, 2] }],
      },
    });

    expect(compiled.stats.excludedHeroObjects).toBe(1);
    expect(compiled.stats.synthesizedLots).toBeGreaterThan(0);
    expect(compiled.residentialInstances.length).toBeGreaterThan(1);
    expect(compiled.foliageInstances.length).toBeGreaterThan(0);
    expect(compiled.roadSplines.length).toBeGreaterThan(0);
    expect(compiled.hotspots.some((h) => h.id === 'hotspot-hero-site')).toBe(true);

    // Verify compiled GLBs parse cleanly via @gltf-transform/core
    const io = new NodeIO();
    const terrainDoc = await io.readBinary(compiled.terrainGlb);
    expect(terrainDoc.getRoot().listMeshes().length).toBe(1);
    expect(compiled.roadsGlb).not.toBeNull();
    const roadsDoc = await io.readBinary(compiled.roadsGlb!);
    expect(roadsDoc.getRoot().listMeshes().length).toBeGreaterThanOrEqual(2);

    const starterGlb = await generateStarterKitGlb('starter-house-gable');
    const starterDoc = await io.readBinary(starterGlb);
    expect(starterDoc.getRoot().listMeshes().length).toBe(2);
  });

  it('decodes Overpass, GeoJSON, PNG RGB, and Terrarium/Mapbox elevation formulas', () => {
    const png = makeTestPng(4, 4, 128, 100, 0);
    const decoded = decodeRgbPng(png);
    expect(decoded.width).toBe(4);
    expect(decoded.height).toBe(4);
    expect(decoded.data[0]).toBe(128);
    expect(decoded.data[1]).toBe(100);
    expect(decodeTerrariumElevation(128, 100, 0)).toBeCloseTo(100, 4);
    expect(decodeMapboxElevation(1, 134, 160)).toBeCloseTo(0, 2);

    const overpass = parseOverpassDataset({
      elements: [
        {
          type: 'way',
          id: 101,
          tags: { highway: 'residential', name: 'Oak Ave' },
          geometry: [
            { lat: -26.235, lon: 27.942 },
            { lat: -26.235, lon: 27.944 },
          ],
        },
        {
          type: 'way',
          id: 102,
          tags: { building: 'house', 'building:levels': '2' },
          geometry: [
            { lat: -26.234, lon: 27.942 },
            { lat: -26.234, lon: 27.9421 },
            { lat: -26.2341, lon: 27.9421 },
            { lat: -26.2341, lon: 27.942 },
          ],
        },
      ],
    });
    expect(overpass.roads).toHaveLength(1);
    expect(overpass.buildings).toHaveLength(1);
    expect(overpass.buildings[0].levels).toBe(2);

    const geojson = parseGeoJsonDataset({
      features: [
        {
          id: 'g1',
          properties: { highway: 'primary', name: 'Main St' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [27.942, -26.235],
              [27.944, -26.235],
            ],
          },
        },
      ],
    });
    expect(geojson.roads).toHaveLength(1);
    expect(geojson.roads[0].kind).toBe('primary');
  });

  it('stages bundle GLBs via WorldbuilderService, validates schema, and swaps model pools', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qeda-wb-test-'));
    try {
      const projectStore = new MotionProjectStore(tmpDir, makeFakeIndex());
      const assetStore = new MotionAssetStore(projectStore);
      const created = await projectStore.createProject({ name: 'Sports Complex World' });
      const opened = await projectStore.openProject(created.id);

      const service = new WorldbuilderService(projectStore, assetStore);
      const result = await service.buildWorld(
        {
          projectId: created.id,
          bbox: SAMPLE_BBOX,
          preloadedDataset: makeSampleDataset(),
          preloadedDem: null,
          pools: {},
          synthesizeSparseLots: true,
        },
        opened.document,
      );

      const nextDoc = applyMotionOps(opened.document, result.ops, {
        now: new Date().toISOString(),
      });
      const validationErrors = validateMotionDocument(nextDoc);
      expect(validationErrors).toEqual([]);

      const propsNode = nextDoc.scene.nodes.find(
        (n) => n.type === 'world.instanced-props' && n.props.category === 'residential',
      );
      expect(propsNode).toBeDefined();

      // Swap model pool to a single asset id via world.swapModelPool op
      const replacementAssetId = (propsNode!.props.poolAssetIds as string[])[0];
      const swappedDoc = applyMotionOps(nextDoc, [
        {
          op: 'world.swapModelPool',
          nodeId: propsNode!.id,
          poolAssetIds: [replacementAssetId],
        },
      ]);
      const updatedPropsNode = swappedDoc.scene.nodes.find((n) => n.id === propsNode!.id);
      expect(updatedPropsNode?.props.poolAssetIds).toEqual([replacementAssetId]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
