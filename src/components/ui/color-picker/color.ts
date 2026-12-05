/**
 * Color math and CSS gradient parsing for the ColorPicker.
 *
 * The HSVA conversion helpers are adapted from react-colorful 5.9.0 (MIT).
 * Gradient parsing follows the shape used by react-best-gradient-color-picker
 * 3.0.14 (MIT), reduced to the linear/radial subset this app emits.
 * See THIRD_PARTY_NOTICES.md for the full license texts.
 */

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface HsvaColor {
  h: number;
  s: number;
  v: number;
  a: number;
}

export type GradientType = 'linear' | 'radial';

export interface GradientStop {
  id: string;
  color: string;
  /** Position in percent, 0–100. */
  position: number;
}

export interface ColorGradient {
  type: GradientType;
  /** Degrees, only meaningful for linear gradients. */
  angle: number;
  stops: GradientStop[];
}

let stopCounter = 0;

export function createStopId(): string {
  stopCounter += 1;
  return `color-stop-${stopCounter}`;
}

export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(Math.max(value, min), max);
}

export function round(value: number, digits = 0): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function hexToRgba(hex: string): RgbaColor {
  let value = hex.trim().replace(/^#/, '');

  if (value.length === 3 || value.length === 4) {
    value = value
      .split('')
      .map((character) => character + character)
      .join('');
  }

  if (value.length !== 6 && value.length !== 8) {
    return { r: 0, g: 0, b: 0, a: 1 };
  }

  const integer = Number.parseInt(value.slice(0, 6), 16);
  if (Number.isNaN(integer)) return { r: 0, g: 0, b: 0, a: 1 };

  return {
    r: (integer >> 16) & 255,
    g: (integer >> 8) & 255,
    b: integer & 255,
    a: value.length === 8 ? Number.parseInt(value.slice(6, 8), 16) / 255 : 1,
  };
}

const hexByte = (value: number): string =>
  clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0');

export function rgbaToHex(
  { r, g, b, a }: RgbaColor,
  includeAlpha = false,
): string {
  const base = `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
  return includeAlpha && a < 1 ? `${base}${hexByte(a * 255)}` : base;
}

export function rgbaToCss({ r, g, b, a }: RgbaColor): string {
  if (a < 1) {
    return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${round(a, 3)})`;
  }
  return rgbaToHex({ r, g, b, a });
}

export function hsvaToRgba({ h, s, v, a }: HsvaColor): RgbaColor {
  const hue = (h / 360) * 6;
  const saturation = s / 100;
  const value = v / 100;

  const sector = Math.floor(hue);
  const brightness = value * (1 - saturation);
  const chroma = value * (1 - (hue - sector) * saturation);
  const intermediate = value * (1 - (1 - hue + sector) * saturation);
  const module = sector % 6;

  return {
    r: round(
      [value, chroma, brightness, brightness, intermediate, value][module] *
        255,
    ),
    g: round(
      [intermediate, value, value, chroma, brightness, brightness][module] *
        255,
    ),
    b: round(
      [brightness, brightness, intermediate, value, value, chroma][module] *
        255,
    ),
    a: round(a, 2),
  };
}

export function rgbaToHsva({ r, g, b, a }: RgbaColor): HsvaColor {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);

  // prettier-ignore
  const hue = delta
    ? max === r
      ? (g - b) / delta
      : max === g
        ? 2 + (b - r) / delta
        : 4 + (r - g) / delta
    : 0;

  return {
    h: 60 * (hue < 0 ? hue + 6 : hue),
    s: max ? (delta / max) * 100 : 0,
    v: (max / 255) * 100,
    a,
  };
}

export function hexToHsva(hex: string): HsvaColor {
  return rgbaToHsva(hexToRgba(hex));
}

export function hsvaToHsla({ h, s, v, a }: HsvaColor): {
  h: number;
  s: number;
  l: number;
  a: number;
} {
  const lightness = ((200 - s) * v) / 100;

  return {
    h: round(h),
    s: round(
      lightness > 0 && lightness < 200
        ? ((s * v) / 100 / (lightness <= 100 ? lightness : 200 - lightness)) *
            100
        : 0,
    ),
    l: round(lightness / 2),
    a: round(a, 2),
  };
}

export function hsvaToHslString(hsva: HsvaColor): string {
  const { h, s, l } = hsvaToHsla(hsva);
  return `hsl(${h}, ${s}%, ${l}%)`;
}

export function hsvaToHslaString(hsva: HsvaColor): string {
  const { h, s, l, a } = hsvaToHsla(hsva);
  return `hsla(${h}, ${s}%, ${l}%, ${a})`;
}

/** Serializes a color the way the app stores it: hex when opaque, rgba otherwise. */
export function hsvaToCss(hsva: HsvaColor): string {
  return rgbaToCss(hsvaToRgba(hsva));
}

const NUMBER = '(-?(?:\\d+\\.|\\.)?\\d+)';
const RGBA_PATTERN = new RegExp(
  `rgba?\\(?\\s*${NUMBER}(%)?[,\\s]+${NUMBER}(%)?[,\\s]+${NUMBER}(%)?,?\\s*[/\\s]*${NUMBER}?(%)?\\s*\\)?`,
  'i',
);
const HSLA_PATTERN = new RegExp(
  `hsla?\\(?\\s*${NUMBER}(deg|rad|grad|turn)?[,\\s]+${NUMBER}%?[,\\s]+${NUMBER}%?,?\\s*[/\\s]*${NUMBER}?(%)?\\s*\\)?`,
  'i',
);
const HSVA_PATTERN = new RegExp(
  `hsva?\\(?\\s*${NUMBER}(deg|rad|grad|turn)?[,\\s]+${NUMBER}%?[,\\s]+${NUMBER}%?,?\\s*[/\\s]*${NUMBER}?(%)?\\s*\\)?`,
  'i',
);

const ANGLE_UNITS: Record<string, number> = {
  grad: 360 / 400,
  turn: 360,
  rad: 360 / (Math.PI * 2),
};

function parseHue(value: string, unit = 'deg'): number {
  const degrees = Number(value) * (ANGLE_UNITS[unit.toLowerCase()] ?? 1);
  return ((degrees % 360) + 360) % 360;
}

function parseRgba(value: string): HsvaColor | null {
  const match = RGBA_PATTERN.exec(value);
  if (!match) return null;

  return rgbaToHsva({
    r: Number(match[1]) / (match[2] ? 100 / 255 : 1),
    g: Number(match[3]) / (match[4] ? 100 / 255 : 1),
    b: Number(match[5]) / (match[6] ? 100 / 255 : 1),
    a: match[7] === undefined ? 1 : Number(match[7]) / (match[8] ? 100 : 1),
  });
}

function parseHsla(value: string): HsvaColor | null {
  const match = HSLA_PATTERN.exec(value);
  if (!match) return null;

  const hue = parseHue(match[1], match[2]);
  const saturation = Number(match[3]);
  const lightness = Number(match[4]);
  const alpha =
    match[5] === undefined ? 1 : Number(match[5]) / (match[6] ? 100 : 1);

  // HSL -> HSV
  const scaled =
    (saturation * (lightness < 50 ? lightness : 100 - lightness)) / 100;

  return {
    h: hue,
    s: scaled > 0 ? ((2 * scaled) / (lightness + scaled)) * 100 : 0,
    v: lightness + scaled,
    a: alpha,
  };
}

function parseHsva(value: string): HsvaColor | null {
  const match = HSVA_PATTERN.exec(value);
  if (!match) return null;

  return {
    h: parseHue(match[1], match[2]),
    s: Number(match[3]),
    v: Number(match[4]),
    a: match[5] === undefined ? 1 : Number(match[5]) / (match[6] ? 100 : 1),
  };
}

function parseViaCanvas(value: string): HsvaColor | null {
  if (typeof document === 'undefined') return null;

  if (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    !CSS.supports('color', value)
  ) {
    return null;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d');
    if (!context) return null;

    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;

    return rgbaToHsva({ r, g, b, a: a / 255 });
  } catch {
    return null;
  }
}

/**
 * Parses any CSS color the renderer understands — hex, rgb(a), hsl(a), hsv(a),
 * and (through a canvas) named/oklch/lab/color() values.
 */
export function parseColor(value: string): HsvaColor | null {
  const input = value.trim();
  if (!input) return null;

  if (input.startsWith('#')) {
    if (!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(input)) {
      return null;
    }
    return hexToHsva(input);
  }

  if (/^rgba?\(/i.test(input)) return parseRgba(input);
  if (/^hsla?\(/i.test(input)) return parseHsla(input);
  if (/^hsva?\(/i.test(input)) return parseHsva(input);

  return parseViaCanvas(input);
}

export function isColorValue(value: string): boolean {
  return parseColor(value) !== null;
}

export function isGradientValue(value: string): boolean {
  return /^(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(/i.test(
    value.trim(),
  );
}

function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';

  for (const character of value) {
    if (character === '(') depth += 1;
    if (character === ')') depth = Math.max(0, depth - 1);

    if (character === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }

    current += character;
  }

  if (current.trim()) parts.push(current.trim());
  return parts;
}

function findMatchingParen(value: string, openIndex: number): number {
  let depth = 0;

  for (let index = openIndex; index < value.length; index += 1) {
    if (value[index] === '(') depth += 1;
    if (value[index] === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }

  return -1;
}

function parseAngle(value: string): number | null {
  const input = value.trim().toLowerCase();

  const angle = /^(-?(?:\d+\.|\.)?\d+)(deg|grad|rad|turn)?$/.exec(input);
  if (angle) {
    return parseHue(angle[1], angle[2] ?? 'deg');
  }

  const direction = /^to\s+(.+)$/.exec(input);
  if (!direction) return null;

  const words = direction[1].split(/\s+/).filter(Boolean).sort().join(' ');
  const angles: Record<string, number> = {
    top: 0,
    'right top': 45,
    right: 90,
    'bottom right': 135,
    bottom: 180,
    'bottom left': 225,
    left: 270,
    'left top': 315,
  };

  return angles[words] ?? null;
}

interface RawStop {
  color: string;
  position: number | null;
}

function splitColorAndPosition(segment: string): RawStop | null {
  const input = segment.trim();
  if (!input) return null;

  let color: string;
  let rest: string;

  if (input.startsWith('#')) {
    const match = /^(#[0-9a-f]{3,8})\b/i.exec(input);
    if (!match) return null;
    color = match[1];
    rest = input.slice(match[0].length).trim();
  } else if (
    /^(?:rgba?|hsla?|hsva?|oklch|oklab|lab|lch|color)\(/i.test(input)
  ) {
    const close = findMatchingParen(input, input.indexOf('('));
    if (close === -1) return null;
    color = input.slice(0, close + 1);
    rest = input.slice(close + 1).trim();
  } else {
    const match = /^([a-z]+)\b/i.exec(input);
    if (!match) return null;
    color = match[1];
    rest = input.slice(match[0].length).trim();
  }

  const position = /^(-?(?:\d+\.|\.)?\d+)%$/.exec(rest);
  if (rest && !position) return null;

  return {
    color,
    position: position ? clamp(Number(position[1]), 0, 100) : null,
  };
}

function normalizeStopColor(color: string): string {
  const parsed = parseColor(color);
  return parsed ? hsvaToCss(parsed) : color;
}

export function sortStops(stops: GradientStop[]): GradientStop[] {
  return [...stops].sort((first, second) => first.position - second.position);
}

function normalizeStops(rawStops: RawStop[]): GradientStop[] {
  const count = rawStops.length;
  const stops: GradientStop[] = rawStops.map((stop, index) => ({
    id: createStopId(),
    color: normalizeStopColor(stop.color),
    position: stop.position ?? (count === 1 ? 0 : (index / (count - 1)) * 100),
  }));

  if (stops.length === 1) {
    stops.push({
      id: createStopId(),
      color: stops[0].color,
      position: 100,
    });
  }

  return sortStops(stops);
}

/** Parses a simple linear/radial CSS gradient into an editable model. */
export function parseGradient(value: string): ColorGradient | null {
  const match = /^(linear|radial)-gradient\s*\(([\s\S]*)\)$/i.exec(
    value.trim(),
  );
  if (!match) return null;

  const type: GradientType =
    match[1].toLowerCase() === 'radial' ? 'radial' : 'linear';
  const parts = splitTopLevel(match[2]);
  if (parts.length === 0) return null;

  let angle = 180;
  let stopParts = parts;

  if (type === 'linear') {
    const parsedAngle = parseAngle(parts[0]);
    if (parsedAngle !== null) {
      angle = parsedAngle;
      stopParts = parts.slice(1);
    }
  } else {
    const firstStop = splitColorAndPosition(parts[0]);
    if (!firstStop || !parseColor(firstStop.color)) {
      stopParts = parts.slice(1);
    }
  }

  const rawStops = stopParts
    .map((part) => splitColorAndPosition(part))
    .filter((stop): stop is RawStop => {
      return stop !== null && parseColor(stop.color) !== null;
    });

  if (rawStops.length === 0) return null;

  return { type, angle, stops: normalizeStops(rawStops) };
}

/** Serializes the editable model to CSS; stops are always emitted in order. */
export function serializeGradient(gradient: ColorGradient): string {
  const stopList = sortStops(gradient.stops)
    .map((stop) => `${stop.color} ${round(stop.position, 1)}%`)
    .join(', ');

  return gradient.type === 'linear'
    ? `linear-gradient(${Math.round(gradient.angle)}deg, ${stopList})`
    : `radial-gradient(circle, ${stopList})`;
}

/** Horizontal preview for the stop bar, regardless of the gradient's angle/type. */
export function gradientToBarCss(stops: GradientStop[]): string {
  const stopList = sortStops(stops)
    .map((stop) => `${stop.color} ${round(stop.position, 2)}%`)
    .join(', ');

  return `linear-gradient(90deg, ${stopList})`;
}

export function colorAtPosition(
  stops: GradientStop[],
  position: number,
): string {
  const sorted = sortStops(stops);
  if (sorted.length === 0) return '#000000';

  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (position <= first.position) return first.color;
  if (position >= last.position) return last.color;

  for (let index = 0; index < sorted.length - 1; index += 1) {
    const from = sorted[index];
    const to = sorted[index + 1];
    if (position < from.position || position > to.position) continue;

    const span = to.position - from.position;
    const ratio = span === 0 ? 0 : (position - from.position) / span;
    const fromColor = parseColor(from.color);
    const toColor = parseColor(to.color);

    if (!fromColor || !toColor) return from.color;

    const fromRgba = hsvaToRgba(fromColor);
    const toRgba = hsvaToRgba(toColor);

    return rgbaToCss({
      r: fromRgba.r + (toRgba.r - fromRgba.r) * ratio,
      g: fromRgba.g + (toRgba.g - fromRgba.g) * ratio,
      b: fromRgba.b + (toRgba.b - fromRgba.b) * ratio,
      a: fromRgba.a + (toRgba.a - fromRgba.a) * ratio,
    });
  }

  return last.color;
}

export function defaultGradient(
  start = '#1e1b4b',
  end = '#0ea5e9',
): ColorGradient {
  return {
    type: 'linear',
    angle: 135,
    stops: [
      { id: createStopId(), color: start, position: 0 },
      { id: createStopId(), color: end, position: 100 },
    ],
  };
}

/** Seeds a two-stop gradient from a solid color, keeping the hue readable. */
export function gradientFromColor(hsva: HsvaColor): ColorGradient {
  const shadow: HsvaColor = {
    ...hsva,
    v: hsva.v >= 50 ? hsva.v - 28 : hsva.v + 28,
  };

  return {
    type: 'linear',
    angle: 135,
    stops: [
      { id: createStopId(), color: hsvaToCss(hsva), position: 0 },
      { id: createStopId(), color: hsvaToCss(shadow), position: 100 },
    ],
  };
}
