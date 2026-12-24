/**
 * lib/motion/nodes/world.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Worldbuilder scene node definitions: terrain, road network, instanced
 * properties/foliage, animated traffic/pedestrian splines, interactive POI
 * hotspots, and physical day/night sky.
 */

import { z } from 'zod';

import { motionVector3Schema, type MotionNodeTypeDefinition } from './definition';

const propInstanceSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
  ry: z.number(),
  sx: z.number().positive(),
  sy: z.number().positive(),
  sz: z.number().positive(),
  variant: z.number().int().min(0),
  tint: z.string().optional(),
});

const splineSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  kind: z.enum(['vehicle', 'pedestrian']),
  points: z.array(motionVector3Schema),
  speed: z.number().positive(),
  count: z.number().int().min(1).max(200),
  closed: z.boolean(),
});

export const worldTerrain: MotionNodeTypeDefinition = {
  id: 'world.terrain',
  label: 'World Terrain',
  category: 'world',
  description: 'Graded DEM terrain mesh compiled by Worldbuilder.',
  defaultName: 'Terrain',
  propsSchema: z.object({
    assetId: z.string().optional(),
    width: z.number().positive(),
    depth: z.number().positive(),
    minY: z.number(),
    maxY: z.number(),
    receiveShadow: z.boolean(),
  }),
  defaultProps: {
    width: 400,
    depth: 400,
    minY: 0,
    maxY: 20,
    receiveShadow: true,
  },
  animatableProperties: {},
  propertyHints: {
    assetId: { label: 'Terrain GLB', control: 'asset', assetKind: 'model', optional: true, group: 'Geometry' },
    width: { label: 'Width (m)', control: 'number', min: 10, max: 10000, step: 10, group: 'Geometry' },
    depth: { label: 'Depth (m)', control: 'number', min: 10, max: 10000, step: 10, group: 'Geometry' },
    minY: { label: 'Min elevation (m)', control: 'number', min: -1000, max: 1000, step: 1, group: 'Geometry' },
    maxY: { label: 'Max elevation (m)', control: 'number', min: -1000, max: 1000, step: 1, group: 'Geometry' },
    receiveShadow: { label: 'Receive shadows', control: 'toggle', group: 'Rendering' },
  },
};

export const worldRoads: MotionNodeTypeDefinition = {
  id: 'world.roads',
  label: 'World Roads',
  category: 'world',
  description: 'Asphalt roads, sidewalks, and lane markings compiled from map vectors.',
  defaultName: 'Roads & Sidewalks',
  propsSchema: z.object({
    assetId: z.string().optional(),
    castShadow: z.boolean().optional(),
    receiveShadow: z.boolean(),
  }),
  defaultProps: {
    receiveShadow: true,
  },
  animatableProperties: {},
  propertyHints: {
    assetId: { label: 'Roads GLB', control: 'asset', assetKind: 'model', optional: true, group: 'Geometry' },
    castShadow: { label: 'Cast shadows', control: 'toggle', group: 'Rendering' },
    receiveShadow: { label: 'Receive shadows', control: 'toggle', group: 'Rendering' },
  },
};

export const worldInstancedProps: MotionNodeTypeDefinition = {
  id: 'world.instanced-props',
  label: 'Instanced World Props',
  category: 'world',
  description: 'GPU-instanced GLB pool (houses, apartments, commercial buildings, or foliage) placed from map footprints.',
  defaultName: 'Instanced Props',
  propsSchema: z.object({
    category: z.enum(['residential', 'apartments', 'commercial', 'foliage']),
    poolAssetIds: z.array(z.string().min(1)),
    instances: z.array(propInstanceSchema),
    castShadow: z.boolean(),
    receiveShadow: z.boolean(),
  }),
  defaultProps: {
    category: 'residential',
    poolAssetIds: [],
    instances: [],
    castShadow: true,
    receiveShadow: true,
  },
  animatableProperties: {},
  propertyHints: {
    category: {
      label: 'Category',
      control: 'select',
      group: 'Instances',
      options: [
        { value: 'residential', label: 'Residential' },
        { value: 'apartments', label: 'Apartments' },
        { value: 'commercial', label: 'Commercial' },
        { value: 'foliage', label: 'Foliage' },
      ],
    },
    castShadow: { label: 'Cast shadows', control: 'toggle', group: 'Rendering' },
    receiveShadow: { label: 'Receive shadows', control: 'toggle', group: 'Rendering' },
  },
};

export const worldTrafficSpline: MotionNodeTypeDefinition = {
  id: 'world.traffic-spline',
  label: 'World Traffic / Crowd',
  category: 'world',
  description: 'Instanced vehicles or pedestrians moving deterministically along map road and footpath splines.',
  defaultName: 'Traffic Splines',
  propsSchema: z.object({
    kind: z.enum(['vehicle', 'pedestrian']),
    poolAssetIds: z.array(z.string().min(1)),
    splines: z.array(splineSchema),
    speedScale: z.number().min(0).max(5),
    timeOffset: z.number(),
  }),
  defaultProps: {
    kind: 'vehicle',
    poolAssetIds: [],
    splines: [],
    speedScale: 1,
    timeOffset: 0,
  },
  animatableProperties: {
    speedScale: { description: 'Traffic/pedestrian speed multiplier.' },
    timeOffset: { description: 'Manual timeline phase offset in seconds.' },
  },
  propertyHints: {
    kind: {
      label: 'Agent kind',
      control: 'segmented',
      group: 'Traffic',
      options: [
        { value: 'vehicle', label: 'Vehicles' },
        { value: 'pedestrian', label: 'Pedestrians' },
      ],
    },
    speedScale: { label: 'Speed scale', control: 'slider', min: 0, max: 5, step: 0.1, group: 'Traffic' },
    timeOffset: { label: 'Time offset', control: 'number', step: 0.1, group: 'Traffic' },
  },
};

export const worldHotspot: MotionNodeTypeDefinition = {
  id: 'world.hotspot',
  label: 'Interactive Hotspot',
  category: 'world',
  description: 'Clickable 3D landmark pin that transitions the Play Mode camera and displays POI metadata.',
  defaultName: 'Hotspot',
  propsSchema: z.object({
    title: z.string().min(1),
    description: z.string(),
    category: z.enum(['building', 'sports', 'park', 'road', 'transit', 'landmark']),
    cameraPosition: motionVector3Schema,
    cameraTarget: motionVector3Schema,
    badgeColor: z.string().optional(),
  }),
  defaultProps: {
    title: 'Landmark',
    description: '',
    category: 'landmark',
    cameraPosition: [25, 18, 25],
    cameraTarget: [0, 0, 0],
    badgeColor: '#3b82f6',
  },
  animatableProperties: {},
  propertyHints: {
    title: { label: 'Title', control: 'text', group: 'Hotspot' },
    description: { label: 'Description', control: 'textarea', group: 'Hotspot' },
    cameraPosition: { label: 'Camera position', control: 'vector3', group: 'Camera Target' },
    cameraTarget: { label: 'Camera target', control: 'vector3', group: 'Camera Target' },
    badgeColor: { label: 'Pin color', control: 'color', group: 'Hotspot' },
  },
};

export const worldSky: MotionNodeTypeDefinition = {
  id: 'world.sky',
  label: 'Physical Sky & Sun',
  category: 'world',
  description: 'Time-of-day physical sky dome, directional sun light with campus-wide shadows, and night fill.',
  defaultName: 'World Sky & Sun',
  propsSchema: z.object({
    timeOfDay: z.number().min(0).max(24),
    worldRadius: z.number().positive(),
    sunIntensity: z.number().min(0).max(8),
    turbidity: z.number().min(0).max(20),
    nightFloodlights: z.boolean(),
  }),
  defaultProps: {
    timeOfDay: 15.5,
    worldRadius: 250,
    sunIntensity: 2.4,
    turbidity: 4.5,
    nightFloodlights: true,
  },
  animatableProperties: {
    timeOfDay: { description: 'Time of day in 24-hour clock (0..24).' },
    sunIntensity: { description: 'Peak directional sun intensity.' },
    turbidity: { description: 'Atmospheric haze/turbidity.' },
  },
  propertyHints: {
    timeOfDay: { label: 'Time of day (hr)', control: 'slider', min: 0, max: 24, step: 0.25, group: 'Sky & Sun' },
    sunIntensity: { label: 'Sun intensity', control: 'slider', min: 0, max: 8, step: 0.1, group: 'Sky & Sun' },
    turbidity: { label: 'Haze (turbidity)', control: 'slider', min: 0.5, max: 20, step: 0.5, group: 'Sky & Sun' },
    worldRadius: { label: 'Shadow radius (m)', control: 'number', min: 30, max: 2500, step: 10, group: 'Shadows' },
    nightFloodlights: { label: 'Night fill lights', control: 'toggle', group: 'Sky & Sun' },
  },
};

export const worldNodes: readonly MotionNodeTypeDefinition[] = [
  worldTerrain,
  worldRoads,
  worldInstancedProps,
  worldTrafficSpline,
  worldHotspot,
  worldSky,
];
