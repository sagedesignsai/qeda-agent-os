import { useMemo } from 'react';

type DraftBounds = {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  width: number;
  depth: number;
};

type DraftPoint = [number, number];
type DraftProp = {
  x: number;
  z: number;
  category: 'house' | 'apartment' | 'commercial' | 'foliage' | 'vehicle';
};
type DraftTerrain = { cols: number; rows: number; heights: number[] };

export type WorldbuilderPlacedFeature = {
  id: string;
  assetId: string;
  name: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
};

interface MotionWorldbuilderDraftPreviewProps {
  bounds: DraftBounds;
  roads: DraftPoint[][];
  footprints: DraftPoint[][];
  terrain: DraftTerrain;
  props: DraftProp[];
  features: WorldbuilderPlacedFeature[];
  placing: boolean;
  selectedModelName?: string;
  onPlace: (position: [number, number, number]) => void;
}

const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 700;

export function MotionWorldbuilderDraftPreview({
  bounds,
  roads,
  footprints,
  terrain,
  props,
  features,
  placing,
  selectedModelName,
  onPlace,
}: MotionWorldbuilderDraftPreviewProps) {
  const project = useMemo(() => {
    const xSpan = Math.max(bounds.width, 1);
    const zSpan = Math.max(bounds.depth, 1);
    return ([x, z]: DraftPoint): [number, number] => [
      ((x - bounds.minX) / xSpan) * VIEW_WIDTH,
      ((z - bounds.minZ) / zSpan) * VIEW_HEIGHT,
    ];
  }, [bounds]);
  const terrainRange = useMemo(() => ({
    min: Math.min(...terrain.heights),
    max: Math.max(...terrain.heights),
  }), [terrain.heights]);

  const sampleHeight = (x: number, z: number) => {
    const gridX = Math.max(0, Math.min(terrain.cols - 1, ((x - bounds.minX) / Math.max(1, bounds.width)) * (terrain.cols - 1)));
    const gridZ = Math.max(0, Math.min(terrain.rows - 1, ((z - bounds.minZ) / Math.max(1, bounds.depth)) * (terrain.rows - 1)));
    const x0 = Math.floor(gridX);
    const z0 = Math.floor(gridZ);
    const x1 = Math.min(terrain.cols - 1, x0 + 1);
    const z1 = Math.min(terrain.rows - 1, z0 + 1);
    const tx = gridX - x0;
    const tz = gridZ - z0;
    const at = (col: number, row: number) => terrain.heights[row * terrain.cols + col] ?? 0;
    const top = at(x0, z0) * (1 - tx) + at(x1, z0) * tx;
    const bottom = at(x0, z1) * (1 - tx) + at(x1, z1) * tx;
    return top * (1 - tz) + bottom * tz;
  };

  const terrainColor = (height: number) => {
    const amount = Math.max(0, Math.min(1, (height - terrainRange.min) / Math.max(0.01, terrainRange.max - terrainRange.min)));
    const low = [39, 80, 57];
    const high = [151, 139, 86];
    const channels = low.map((channel, index) => Math.round(channel + (high[index] - channel) * amount));
    return `rgb(${channels[0]}, ${channels[1]}, ${channels[2]})`;
  };

  return (
    <div className="relative min-h-64 flex-1 overflow-hidden rounded-lg border border-border/60 bg-[#24372f]">
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Top-down preview of generated terrain, roads, buildings, and placed features"
        className={`block h-full min-h-64 w-full ${placing ? 'cursor-crosshair' : ''}`}
        onClick={(event) => {
          if (!placing) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const x = bounds.minX + ((event.clientX - rect.left) / rect.width) * bounds.width;
          const z = bounds.minZ + ((event.clientY - rect.top) / rect.height) * bounds.depth;
          onPlace([x, sampleHeight(x, z), z]);
        }}
      >
        <defs>
          <pattern id="worldbuilder-grid" width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M 50 0 L 0 0 0 50" fill="none" stroke="rgba(255,255,255,.045)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="#29483b" />
        <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="url(#worldbuilder-grid)" />
        {Array.from({ length: Math.max(0, terrain.rows - 1) }, (_, row) =>
          Array.from({ length: Math.max(0, terrain.cols - 1) }, (_, col) => {
            const heights = terrain.heights;
            const average = (
              (heights[row * terrain.cols + col] ?? 0) +
              (heights[row * terrain.cols + col + 1] ?? 0) +
              (heights[(row + 1) * terrain.cols + col] ?? 0) +
              (heights[(row + 1) * terrain.cols + col + 1] ?? 0)
            ) / 4;
            return (
              <rect
                key={`terrain-${row}-${col}`}
                x={(col / (terrain.cols - 1)) * VIEW_WIDTH}
                y={(row / (terrain.rows - 1)) * VIEW_HEIGHT}
                width={VIEW_WIDTH / (terrain.cols - 1) + 0.5}
                height={VIEW_HEIGHT / (terrain.rows - 1) + 0.5}
                fill={terrainColor(average)}
                fillOpacity=".62"
              />
            );
          }),
        )}
        {footprints.map((polygon, index) => {
          const points = polygon.map(project).map(([x, y]) => `${x},${y}`).join(' ');
          return (
            <polygon
              key={`building-${index}`}
              points={points}
              fill="#c8b99b"
              fillOpacity=".82"
              stroke="#e8dcc5"
              strokeOpacity=".75"
              strokeWidth="1.2"
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
        {roads.map((road, index) => {
          const points = road.map(project).map(([x, y]) => `${x},${y}`).join(' ');
          return (
            <polyline
              key={`road-${index}`}
              points={points}
              fill="none"
              stroke="#d7d4c9"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
        {props.map((item, index) => {
          const [x, y] = project([item.x, item.z]);
          const color = item.category === 'foliage'
            ? '#79b86c'
            : item.category === 'vehicle'
              ? '#65a8ff'
              : '#f3b34c';
          return <circle key={`prop-${index}`} cx={x} cy={y} r="3.2" fill={color} stroke="#15251e" strokeWidth="1" vectorEffect="non-scaling-stroke" />;
        })}
        {features.map((feature) => {
          const [x, y] = project([feature.position[0], feature.position[2]]);
          return (
            <g key={feature.id} transform={`translate(${x} ${y})`}>
              <circle r="13" fill="#2563eb" fillOpacity=".24" />
              <path d="M-7 -7L7 7M7 -7L-7 7" stroke="#bfdbfe" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}
        {placing && <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="transparent" />}
      </svg>
      <div className="pointer-events-none absolute left-2 top-2 rounded bg-background/90 px-2 py-1 text-[10px] text-muted-foreground backdrop-blur">
        Top-down draft · {Math.round(bounds.width)} × {Math.round(bounds.depth)} m
      </div>
      {placing && (
        <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded bg-background/90 px-3 py-1.5 text-[11px] text-foreground shadow-sm backdrop-blur">
          Click to place {selectedModelName || 'model'}
        </div>
      )}
    </div>
  );
}
