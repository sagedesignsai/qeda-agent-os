import { mulberry32 } from './codec';
import type { GenerativeBackgroundConfig } from './types';

interface Point {
  x: number;
  y: number;
}

interface CellSite extends Point {
  restX: number;
  restY: number;
  phase: number;
  colorIndex: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function colorWithAlpha(color: string, alpha: number): string {
  const raw = color.replace(/^#/, '');
  const expanded = /^[\da-f]{3}$/i.test(raw)
    ? raw
        .split('')
        .map((channel) => `${channel}${channel}`)
        .join('')
    : raw;
  if (!/^[\da-f]{6}$/i.test(expanded)) {
    return `rgba(255, 255, 255, ${alpha})`;
  }
  const red = Number.parseInt(expanded.slice(0, 2), 16);
  const green = Number.parseInt(expanded.slice(2, 4), 16);
  const blue = Number.parseInt(expanded.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function latticeValue(x: number, y: number, seed: number): number {
  const raw = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return (raw - Math.floor(raw)) * 2 - 1;
}

function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const top =
    latticeValue(x0, y0, seed) * (1 - sx) + latticeValue(x0 + 1, y0, seed) * sx;
  const bottom =
    latticeValue(x0, y0 + 1, seed) * (1 - sx) +
    latticeValue(x0 + 1, y0 + 1, seed) * sx;
  return top * (1 - sy) + bottom * sy;
}

function layeredNoise(x: number, y: number, seed: number): number {
  return (
    valueNoise(x, y, seed) * 0.58 +
    valueNoise(x * 2.17 + 13.4, y * 2.17 - 7.2, seed + 19) * 0.29 +
    valueNoise(x * 4.61 - 3.8, y * 4.61 + 9.1, seed + 47) * 0.13
  );
}

export function drawContourBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: GenerativeBackgroundConfig,
  timeMs: number,
): void {
  const palette =
    config.colors.length > 0 ? config.colors : ['#78d2c2', '#f0d7a1'];
  const time = config.animated ? (timeMs / 1000) * config.speed : 0;
  const columns = 76;
  const rows = Math.max(28, Math.round((columns * height) / width));
  const gridWidth = columns + 1;
  const values = new Float32Array(gridWidth * (rows + 1));
  const relief = 0.62 + (config.intensity / 100) * 0.8;
  const xDrift = time * 0.08;
  const yDrift = -time * 0.055;

  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= columns; col++) {
      const u = col / columns;
      const v = row / rows;
      const broad = layeredNoise(
        u * 3.4 + xDrift,
        v * 3.4 + yDrift,
        config.seed,
      );
      const basin =
        Math.sin(u * Math.PI * 1.3 + config.seed * 0.03) *
        Math.cos(v * Math.PI * 1.1 - config.seed * 0.021) *
        0.18;
      values[row * gridWidth + col] = (broad + basin) * relief;
    }
  }

  ctx.save();
  ctx.fillStyle = config.baseColor || '#0b1118';
  ctx.fillRect(0, 0, width, height);

  const wash = ctx.createRadialGradient(
    width * 0.48,
    height * 0.52,
    0,
    width * 0.48,
    height * 0.52,
    Math.max(width, height) * 0.72,
  );
  wash.addColorStop(0, colorWithAlpha(palette[0] ?? '#78d2c2', 0.22));
  wash.addColorStop(1, 'transparent');
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, width, height);

  const levelCount = clamp(Math.round(config.density * 1.05), 6, 20);
  const stepX = width / columns;
  const stepY = height / rows;

  for (let levelIndex = 0; levelIndex < levelCount; levelIndex++) {
    const level = -0.82 + ((levelIndex + 0.5) / levelCount) * 1.64;
    ctx.beginPath();

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const x = col * stepX;
        const y = row * stepY;
        const topLeft = values[row * gridWidth + col] ?? 0;
        const topRight = values[row * gridWidth + col + 1] ?? 0;
        const bottomRight = values[(row + 1) * gridWidth + col + 1] ?? 0;
        const bottomLeft = values[(row + 1) * gridWidth + col] ?? 0;
        const crossings: Point[] = [];

        addCrossing(crossings, topLeft, topRight, level, x, y, x + stepX, y);
        addCrossing(
          crossings,
          topRight,
          bottomRight,
          level,
          x + stepX,
          y,
          x + stepX,
          y + stepY,
        );
        addCrossing(
          crossings,
          bottomRight,
          bottomLeft,
          level,
          x + stepX,
          y + stepY,
          x,
          y + stepY,
        );
        addCrossing(crossings, bottomLeft, topLeft, level, x, y + stepY, x, y);

        if (crossings.length === 2) {
          traceSegment(ctx, crossings[0], crossings[1]);
        } else if (crossings.length === 4) {
          const center = (topLeft + topRight + bottomRight + bottomLeft) / 4;
          if (center >= level === topLeft >= level) {
            traceSegment(ctx, crossings[0], crossings[1]);
            traceSegment(ctx, crossings[2], crossings[3]);
          } else {
            traceSegment(ctx, crossings[0], crossings[3]);
            traceSegment(ctx, crossings[1], crossings[2]);
          }
        }
      }
    }

    ctx.strokeStyle = palette[levelIndex % palette.length];
    ctx.globalAlpha = 0.3 + ((levelIndex % 4) / 4) * 0.52;
    ctx.lineWidth = levelIndex % 5 === 0 ? 1.6 : 0.8;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function addCrossing(
  crossings: Point[],
  fromValue: number,
  toValue: number,
  threshold: number,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): void {
  if (fromValue < threshold === toValue < threshold) return;
  const ratio = (threshold - fromValue) / (toValue - fromValue);
  crossings.push({
    x: fromX + (toX - fromX) * ratio,
    y: fromY + (toY - fromY) * ratio,
  });
}

function traceSegment(
  ctx: CanvasRenderingContext2D,
  from: Point | undefined,
  to: Point | undefined,
): void {
  if (!from || !to) return;
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
}

export function drawPrismaticCellsBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: GenerativeBackgroundConfig,
  timeMs: number,
): void {
  const palette =
    config.colors.length > 0 ? config.colors : ['#75f0d7', '#dd79ff'];
  const rng = mulberry32(config.seed * 73 + 19);
  const time = config.animated ? (timeMs / 1000) * config.speed : 0;
  const columns = clamp(Math.round(5 + config.density * 0.48), 6, 16);
  const rows = Math.max(3, Math.round((columns * height) / width));
  const cellWidth = width / columns;
  const cellHeight = height / rows;
  const sites: CellSite[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const restX = (col + 0.5 + (rng() - 0.5) * 0.66) * cellWidth;
      const restY = (row + 0.5 + (rng() - 0.5) * 0.66) * cellHeight;
      sites.push({
        x: restX,
        y: restY,
        restX,
        restY,
        phase: rng() * Math.PI * 2,
        colorIndex: Math.floor(rng() * palette.length),
      });
    }
  }

  if (config.animated) {
    for (const site of sites) {
      site.x =
        site.restX + Math.sin(time * 0.6 + site.phase) * cellWidth * 0.075;
      site.y =
        site.restY + Math.cos(time * 0.47 + site.phase) * cellHeight * 0.075;
    }
  }

  ctx.save();
  ctx.fillStyle = config.baseColor || '#0c1020';
  ctx.fillRect(0, 0, width, height);

  const inset =
    Math.min(width, height) * (0.002 + (config.intensity / 100) * 0.01);
  for (const site of sites) {
    let polygon: Point[] = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ];

    for (const other of sites) {
      if (other === site || polygon.length === 0) continue;
      polygon = clipToBisector(polygon, site, other);
    }
    if (polygon.length < 3) continue;

    ctx.beginPath();
    polygon.forEach((point, index) => {
      const dx = point.x - site.x;
      const dy = point.y - site.y;
      const distance = Math.hypot(dx, dy);
      const shrink = distance > 0 ? Math.min(0.25, inset / distance) : 0;
      const x = point.x - dx * shrink;
      const y = point.y - dy * shrink;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = palette[site.colorIndex] ?? palette[0] ?? '#75f0d7';
    ctx.globalAlpha = 0.68 + (config.intensity / 100) * 0.25;
    ctx.fill();

    ctx.strokeStyle = config.baseColor || '#0c1020';
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = Math.max(0.8, inset * 1.65);
    ctx.stroke();
  }
  ctx.restore();
}

function clipToBisector(polygon: Point[], site: Point, other: Point): Point[] {
  const a = 2 * (other.x - site.x);
  const b = 2 * (other.y - site.y);
  const c =
    other.x * other.x + other.y * other.y - site.x * site.x - site.y * site.y;
  const clipped: Point[] = [];
  let start = polygon[polygon.length - 1];
  if (!start) return clipped;

  let startInside = a * start.x + b * start.y <= c + 1e-6;
  for (const end of polygon) {
    const endInside = a * end.x + b * end.y <= c + 1e-6;
    if (endInside !== startInside) {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const denominator = a * dx + b * dy;
      if (Math.abs(denominator) > 1e-8) {
        const ratio = (c - a * start.x - b * start.y) / denominator;
        clipped.push({
          x: start.x + dx * ratio,
          y: start.y + dy * ratio,
        });
      }
    }
    if (endInside) clipped.push(end);
    start = end;
    startInside = endInside;
  }
  return clipped;
}

export function drawMoireBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: GenerativeBackgroundConfig,
  timeMs: number,
): void {
  const palette =
    config.colors.length > 0 ? config.colors : ['#38bdf8', '#c084fc'];
  const time = config.animated ? (timeMs / 1000) * config.speed : 0;
  const minDimension = Math.min(width, height);
  const ringCount = clamp(Math.round(config.density * 2.55), 12, 32);
  const detail = 0.005 + (config.intensity / 100) * 0.03;
  const centers = [
    { x: width * 0.28, y: height * 0.5 },
    { x: width * 0.72, y: height * 0.44 },
    { x: width * 0.52, y: height * 0.2 },
  ];

  ctx.save();
  ctx.fillStyle = config.baseColor || '#080915';
  ctx.fillRect(0, 0, width, height);

  centers.forEach((center, centerIndex) => {
    for (let family = 0; family < 2; family++) {
      const offset = (family === 0 ? -1 : 1) * minDimension * 0.012;
      const cx = center.x + offset;
      const cy = center.y - offset * 0.5;
      const petals = 4 + ((config.seed + centerIndex * 3 + family * 2) % 6);
      const direction = family === 0 ? 1 : -1;

      for (let ring = 0; ring < ringCount; ring++) {
        const progress = (ring + 1) / ringCount;
        const baseRadius = minDimension * (0.025 + progress * 0.66);
        const amplitude = minDimension * detail * (0.45 + progress * 0.55);
        const phase =
          config.seed * 0.013 +
          centerIndex * 0.81 +
          family * 0.39 +
          ring * 0.11 +
          time * direction * 0.32;

        ctx.beginPath();
        const samples = 112;
        for (let sample = 0; sample <= samples; sample++) {
          const angle = (sample / samples) * Math.PI * 2;
          const ripple =
            Math.sin(angle * petals + phase) * amplitude +
            Math.sin(angle * (petals + 2) - phase * 0.73) * amplitude * 0.28;
          const radius = baseRadius + ripple;
          const x = cx + Math.cos(angle) * radius;
          const y = cy + Math.sin(angle) * radius * 0.72;
          if (sample === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle =
          palette[(ring + centerIndex + family) % palette.length] ??
          palette[0] ??
          '#38bdf8';
        ctx.globalAlpha = 0.13 + progress * 0.31;
        ctx.lineWidth = family === 0 ? 0.8 : 1.05;
        ctx.stroke();
      }
    }
  });
  ctx.restore();
}
