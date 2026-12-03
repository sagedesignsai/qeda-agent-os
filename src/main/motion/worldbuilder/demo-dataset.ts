/**
 * main/motion/worldbuilder/demo-dataset.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Minimal demo OSM dataset for offline preview when Overpass API is unavailable.
 * Provides a small urban area with roads, buildings, trees, and POIs.
 */

import type { GeoBBox, GeoPoint, WorldOsmDataset } from '../../../lib/motion/worldbuilder/types';

const DEMO_BOUNDS: GeoBBox = {
  south: -26.2385,
  west: 27.941,
  north: -26.234,
  east: 27.946,
};

export function createDemoOsmDataset(bbox: GeoBBox = DEMO_BOUNDS): WorldOsmDataset {
  const dataset: WorldOsmDataset = {
    roads: [
      {
        id: 'road-1',
        name: 'Main Street',
        kind: 'primary',
        points: [
          { lat: -26.235, lon: 27.943 },
          { lat: -26.238, lon: 27.943 },
        ],
        lanes: 2,
      },
      {
        id: 'road-2',
        name: 'Side Avenue',
        kind: 'secondary',
        points: [
          { lat: -26.236, lon: 27.941 },
          { lat: -26.236, lon: 27.945 },
        ],
        lanes: 1,
      },
      {
        id: 'road-3',
        name: 'Park Lane',
        kind: 'residential',
        points: [
          { lat: -26.234, lon: 27.944 },
          { lat: -26.238, lon: 27.944 },
        ],
      },
    ],
    buildings: [
      {
        id: 'bldg-1',
        kind: 'residential',
        polygon: [
          { lat: -26.2355, lon: 27.9420 },
          { lat: -26.2355, lon: 27.9430 },
          { lat: -26.2365, lon: 27.9430 },
          { lat: -26.2365, lon: 27.9420 },
        ],
        levels: 2,
        heightMeters: 8,
      },
      {
        id: 'bldg-2',
        kind: 'commercial',
        polygon: [
          { lat: -26.2360, lon: 27.9435 },
          { lat: -26.2360, lon: 27.9450 },
          { lat: -26.2375, lon: 27.9450 },
          { lat: -26.2375, lon: 27.9435 },
        ],
        levels: 3,
        heightMeters: 12,
      },
      {
        id: 'bldg-3',
        kind: 'apartments',
        polygon: [
          { lat: -26.2340, lon: 27.9410 },
          { lat: -26.2340, lon: 27.9425 },
          { lat: -26.2350, lon: 27.9425 },
          { lat: -26.2350, lon: 27.9410 },
        ],
        levels: 5,
        heightMeters: 18,
      },
    ],
    landuse: [
      {
        id: 'park-1',
        kind: 'park',
        polygon: [
          { lat: -26.2370, lon: 27.9410 },
          { lat: -26.2370, lon: 27.9435 },
          { lat: -26.2385, lon: 27.9435 },
          { lat: -26.2385, lon: 27.9410 },
        ],
      },
      {
        id: 'water-1',
        kind: 'water',
        polygon: [
          { lat: -26.2340, lon: 27.9450 },
          { lat: -26.2340, lon: 27.9460 },
          { lat: -26.2350, lon: 27.9460 },
          { lat: -26.2350, lon: 27.9450 },
        ],
      },
    ],
    trees: [
      { id: 'tree-1', point: { lat: -26.2372, lon: 27.9418 } },
      { id: 'tree-2', point: { lat: -26.2375, lon: 27.9420 } },
      { id: 'tree-3', point: { lat: -26.2378, lon: 27.9418 } },
      { id: 'tree-4', point: { lat: -26.2375, lon: 27.9425 } },
      { id: 'tree-5', point: { lat: -26.2380, lon: 27.9428 } },
    ],
    pois: [
      {
        id: 'poi-1',
        name: 'Community Center',
        category: 'building',
        point: { lat: -26.2365, lon: 27.9442 },
        description: 'Local community hub',
      },
      {
        id: 'poi-2',
        name: 'Demo Park',
        category: 'park',
        point: { lat: -26.2375, lon: 27.9420 },
        description: 'Public recreational area',
      },
    ],
  };

  if (bbox === DEMO_BOUNDS) return dataset;

  // Keep the offline sample centered on the user's selection instead of
  // returning Johannesburg geometry for an unrelated location.
  const mapPoint = ({ lat, lon }: GeoPoint): GeoPoint => ({
    lat: bbox.south + ((lat - DEMO_BOUNDS.south) / (DEMO_BOUNDS.north - DEMO_BOUNDS.south)) * (bbox.north - bbox.south),
    lon: bbox.west + ((lon - DEMO_BOUNDS.west) / (DEMO_BOUNDS.east - DEMO_BOUNDS.west)) * (bbox.east - bbox.west),
  });

  return {
    roads: dataset.roads.map((road) => ({ ...road, points: road.points.map(mapPoint) })),
    buildings: dataset.buildings.map((building) => ({ ...building, polygon: building.polygon.map(mapPoint) })),
    landuse: dataset.landuse.map((area) => ({ ...area, polygon: area.polygon.map(mapPoint) })),
    trees: dataset.trees.map((tree) => ({ ...tree, point: mapPoint(tree.point) })),
    pois: dataset.pois.map((poi) => ({ ...poi, point: mapPoint(poi.point) })),
  };
}
