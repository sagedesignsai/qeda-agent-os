/** Expressive title treatments inspired by HyperFrames' kinetic type library. */

import { gsap } from 'gsap';
import type { NativePrimitiveHandler } from './types';
import { clamp01, varNumber, varString } from './types';

type State = Record<string, number>;

const CACHE = new Map<string, { timeline: gsap.core.Timeline; state: State }>();
const CACHE_LIMIT = 64;

function sample(
  entry: string,
  vars: Record<string, unknown>,
  durationMs: number,
  localTimeMs: number,
  build: (state: State, timeline: gsap.core.Timeline) => void,
): State {
  const key = `${entry}:${durationMs}:${JSON.stringify(vars)}`;
  let item = CACHE.get(key);
  if (!item) {
    const state: State = {};
    const timeline = gsap.timeline({ paused: true });
    build(state, timeline);
    item = { timeline, state };
    CACHE.set(key, item);
    if (CACHE.size > CACHE_LIMIT) {
      const first = CACHE.keys().next().value;
      if (first) {
        CACHE.get(first)?.timeline.kill();
        CACHE.delete(first);
      }
    }
  }
  item.timeline.time(Math.max(0, localTimeMs / 1000), true);
  return item.state;
}

function typeface(vars: Record<string, unknown>): string {
  const value = varString(vars, 'font', 'sans');
  if (value === 'serif') return 'Georgia, "Times New Roman", serif';
  if (value === 'mono') return 'ui-monospace, Consolas, monospace';
  return 'Inter, system-ui, sans-serif';
}

function size(vars: Record<string, unknown>, height: number, fallback: number): number {
  return Math.max(18, Math.min(height * 0.38, height * varNumber(vars, 'size', fallback) / 100));
}

function fittedSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  preferred: number,
  maxWidth: number,
  font: string,
  weight: number,
): number {
  let px = preferred;
  while (px > 18) {
    ctx.font = `${weight} ${px}px ${font}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 2;
  }
  return px;
}

function clamped(value: number): number {
  return clamp01(value);
}

function splitWords(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

// ── Headline Slam ──────────────────────────────────────────────────────────

interface SlamLayout {
  words: string[];
  accentWord: number;
  accent: string;
  font: string;
  size: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

export const headlineSlamHandler: NativePrimitiveHandler<SlamLayout> = {
  entry: 'native/headline-slam',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const duration = Math.max(0.1, ctx.durationMs / 1000);
    const inDuration = Math.min(0.78, duration * 0.28);
    const outDuration = Math.min(0.5, duration * 0.18);
    const outAt = Math.max(inDuration, duration - outDuration);
    const state = sample('native/headline-slam', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      Object.assign(v, { x: 0, y: 0, scale: 1.65, rotation: -5, opacity: 0 });
      tl.fromTo(v, { scale: 1.65, rotation: -5, opacity: 0 }, {
        scale: 1, rotation: 0, opacity: 1, duration: inDuration, ease: 'back.out(1.7)', immediateRender: false,
      }, 0);
      const impact = Math.min(inDuration * 0.72, Math.max(0.18, duration * 0.12));
      tl.fromTo(v, { x: -8, y: 4 }, { x: 7, y: -3, duration: 0.045, ease: 'none', immediateRender: false }, impact);
      tl.to(v, { x: -4, y: 2, duration: 0.045, ease: 'none' }, impact + 0.045);
      tl.to(v, { x: 0, y: 0, duration: 0.1, ease: 'power2.out' }, impact + 0.09);
      if (outAt + outDuration <= duration + 0.02) {
        tl.to(v, { y: -ctx.canvasHeight * 0.12, scale: 0.92, opacity: 0, duration: outDuration, ease: 'expo.in' }, outAt);
      }
    });
    return {
      words: splitWords(varString(ctx.vars, 'text', 'Ship it today')),
      accentWord: Math.trunc(varNumber(ctx.vars, 'accentWord', 1)),
      accent: varString(ctx.vars, 'accent', '#a5b4fc'),
      font: typeface(ctx.vars),
      size: size(ctx.vars, ctx.canvasHeight, 16),
      x: ctx.canvasWidth / 2 + (state.x ?? 0),
      y: ctx.canvasHeight / 2 + (state.y ?? 0),
      scale: state.scale ?? 1.65,
      rotation: state.rotation ?? -5,
      opacity: state.opacity ?? 0,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate((d.rotation * Math.PI) / 180);
    ctx.scale(d.scale, d.scale);
    ctx.globalAlpha *= clamped(d.opacity);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const full = d.words.join(' ');
    const px = fittedSize(ctx, full, d.size, ctx.canvas.width * 0.88, d.font, 900);
    ctx.font = `900 ${px}px ${d.font}`;
    const widths = d.words.map((word) => ctx.measureText(word).width);
    const gap = px * 0.14;
    const rowWidth = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1);
    let x = -rowWidth / 2;
    d.words.forEach((word, index) => {
      ctx.fillStyle = index === d.accentWord ? d.accent : '#f8fafc';
      ctx.textAlign = 'left';
      ctx.fillText(word, x, 0);
      x += widths[index] + gap;
    });
    ctx.restore();
  },
};

// ── Prism Echo ────────────────────────────────────────────────────────────

interface EchoLayout {
  text: string;
  font: string;
  size: number;
  x: number;
  y: number;
  settle: number;
  opacity: number;
  accent: string;
  accent2: string;
  depth: number;
}

export const prismEchoHandler: NativePrimitiveHandler<EchoLayout> = {
  entry: 'native/prism-echo',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const seconds = ctx.durationMs / 1000;
    const state = sample('native/prism-echo', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      Object.assign(v, { settle: 0, opacity: 0, y: 0 });
      tl.fromTo(v, { settle: 0, opacity: 0 }, {
        settle: 1, opacity: 1, duration: Math.min(1.1, Math.max(0.55, seconds * 0.3)),
        ease: 'expo.out', immediateRender: false,
      }, 0.05);
      const exit = Math.max(1.2, seconds - 0.34);
      if (exit < seconds) tl.to(v, { opacity: 0, y: -24, duration: Math.min(0.34, seconds - exit), ease: 'power2.in' }, exit);
    });
    return {
      text: varString(ctx.vars, 'text', 'Afterimage'),
      font: typeface(ctx.vars),
      size: size(ctx.vars, ctx.canvasHeight, 15),
      x: ctx.canvasWidth / 2,
      y: ctx.canvasHeight / 2 + (state.y ?? 0),
      settle: state.settle ?? 0,
      opacity: state.opacity ?? 0,
      accent: varString(ctx.vars, 'accent', '#67e8f9'),
      accent2: varString(ctx.vars, 'accent2', '#f0abfc'),
      depth: Math.max(4, Math.min(48, varNumber(ctx.vars, 'depth', 26))),
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const px = fittedSize(ctx, d.text, d.size, ctx.canvas.width * 0.88, d.font, 800);
    ctx.font = `800 ${px}px ${d.font}`;
    const spread = d.depth * (1 - clamped(d.settle));
    ctx.globalAlpha *= clamped(d.opacity) * (0.2 + (1 - clamped(d.settle)) * 0.44);
    ctx.fillStyle = d.accent;
    ctx.fillText(d.text, d.x - spread, d.y - spread * 0.28, ctx.canvas.width * 0.9);
    ctx.fillStyle = d.accent2;
    ctx.fillText(d.text, d.x + spread, d.y + spread * 0.28, ctx.canvas.width * 0.9);
    ctx.globalAlpha = op.opacity * clamped(d.opacity);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(d.text, d.x, d.y, ctx.canvas.width * 0.9);
    ctx.restore();
  },
};

// ── Spectrum Sweep ────────────────────────────────────────────────────────

interface SweepLayout {
  text: string;
  font: string;
  size: number;
  x: number;
  y: number;
  sweep: number;
  opacity: number;
  accent: string;
}

export const spectrumSweepHandler: NativePrimitiveHandler<SweepLayout> = {
  entry: 'native/spectrum-sweep',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const seconds = Math.max(0.1, ctx.durationMs / 1000);
    const sweepStart = Math.min(0.45, seconds * 0.18);
    const sweepDuration = Math.min(1.05, Math.max(0.55, seconds * 0.34));
    const state = sample('native/spectrum-sweep', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      Object.assign(v, { sweep: -0.28, opacity: 0 });
      tl.to(v, { opacity: 1, duration: 0.28, ease: 'power2.out' }, 0.04);
      tl.to(v, { sweep: 1.28, duration: Math.min(sweepDuration, Math.max(0.1, seconds - sweepStart)), ease: 'sine.inOut' }, sweepStart);
      const exit = seconds - 0.25;
      if (exit > sweepStart + 0.1) tl.to(v, { opacity: 0, duration: 0.22, ease: 'power1.in' }, exit);
    });
    return {
      text: varString(ctx.vars, 'text', 'Light finds its way'),
      font: typeface(ctx.vars),
      size: size(ctx.vars, ctx.canvasHeight, 15),
      x: ctx.canvasWidth / 2,
      y: ctx.canvasHeight / 2,
      sweep: state.sweep ?? -0.28,
      opacity: state.opacity ?? 0,
      accent: varString(ctx.vars, 'accent', '#a5b4fc'),
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    ctx.globalAlpha *= clamped(d.opacity);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const px = fittedSize(ctx, d.text, d.size, ctx.canvas.width * 0.88, d.font, 800);
    ctx.font = `800 ${px}px ${d.font}`;
    const width = Math.max(1, Math.min(ctx.canvas.width * 0.9, ctx.measureText(d.text).width));
    const center = d.x + (d.sweep * 0.5 + 0.5) * width;
    const gradient = ctx.createLinearGradient(center - width * 0.48, d.y, center + width * 0.48, d.y);
    gradient.addColorStop(0, '#f8fafc');
    gradient.addColorStop(0.36, '#f8fafc');
    gradient.addColorStop(0.47, d.accent);
    gradient.addColorStop(0.5, '#ffffff');
    gradient.addColorStop(0.53, d.accent);
    gradient.addColorStop(0.64, '#f8fafc');
    gradient.addColorStop(1, '#f8fafc');
    ctx.fillStyle = gradient;
    ctx.fillText(d.text, d.x, d.y, ctx.canvas.width * 0.9);
    ctx.restore();
  },
};

// ── Orbit Type ────────────────────────────────────────────────────────────

interface OrbitLayout {
  text: string;
  font: string;
  size: number;
  x: number;
  y: number;
  progress: number;
  accent: string;
}

export const orbitTypeHandler: NativePrimitiveHandler<OrbitLayout> = {
  entry: 'native/orbit-type',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const state = sample('native/orbit-type', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      v.progress = 0;
      tl.to(v, { progress: 1, duration: Math.min(1.65, Math.max(0.8, ctx.durationMs / 1000 * 0.4)), ease: 'expo.out' }, 0.1);
    });
    return {
      text: varString(ctx.vars, 'text', 'OUT OF THE ORDINARY'),
      font: typeface(ctx.vars),
      size: size(ctx.vars, ctx.canvasHeight, 12),
      x: ctx.canvasWidth / 2,
      y: ctx.canvasHeight / 2,
      progress: clamped(state.progress ?? 0),
      accent: varString(ctx.vars, 'accent', '#c4b5fd'),
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    const glyphs = Array.from(d.text);
    if (!glyphs.length) return;
    ctx.save();
    ctx.font = `750 ${d.size}px ${d.font}`;
    const widths = glyphs.map((glyph) => ctx.measureText(glyph).width);
    const total = widths.reduce((sum, width) => sum + width, 0);
    const fit = Math.min(1, (ctx.canvas.width * 0.86) / Math.max(1, total));
    const px = d.size * fit;
    ctx.font = `750 ${px}px ${d.font}`;
    const fittedWidths = glyphs.map((glyph) => ctx.measureText(glyph).width);
    const row = fittedWidths.reduce((sum, width) => sum + width, 0);
    const radius = Math.min(px * 1.65, ctx.canvas.width * 0.28);
    let nextX = -row / 2;
    const p = clamped(d.progress);
    glyphs.forEach((glyph, index) => {
      const t = glyphs.length <= 1 ? 0.5 : index / (glyphs.length - 1);
      const angle = Math.PI + t * Math.PI;
      const orbitX = Math.cos(angle) * radius;
      const orbitY = Math.sin(angle) * radius;
      const targetX = nextX + fittedWidths[index] / 2;
      const x = orbitX + (targetX - orbitX) * p;
      const y = orbitY * (1 - p);
      const rotation = (angle + Math.PI / 2) * (1 - p);
      ctx.save();
      ctx.translate(d.x + x, d.y + y);
      ctx.rotate(rotation);
      ctx.globalAlpha *= 0.28 + p * 0.72;
      ctx.fillStyle = index === Math.floor(glyphs.length / 2) ? d.accent : '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(glyph, 0, 0);
      ctx.restore();
      nextX += fittedWidths[index];
    });
    ctx.restore();
  },
};
