/** Interactive guidance and product-demo overlays for recorded app footage. */

import { gsap } from 'gsap';
import type { NativePrimitiveHandler, NativeRect } from './types';
import { clamp01, hexWithAlpha, varNumber, varRect, varString } from './types';

type NumericState = Record<string, number>;
const TIMELINES = new Map<string, { timeline: gsap.core.Timeline; state: NumericState }>();

function sample(
  entry: string,
  vars: Record<string, unknown>,
  durationMs: number,
  timeMs: number,
  build: (state: NumericState, timeline: gsap.core.Timeline) => void,
): NumericState {
  const key = `${entry}:${durationMs}:${JSON.stringify(vars)}`;
  let cached = TIMELINES.get(key);
  if (!cached) {
    const state: NumericState = {};
    const timeline = gsap.timeline({ paused: true });
    build(state, timeline);
    cached = { timeline, state };
    TIMELINES.set(key, cached);
    if (TIMELINES.size > 64) {
      const oldest = TIMELINES.keys().next().value;
      if (oldest) {
        TIMELINES.get(oldest)?.timeline.kill();
        TIMELINES.delete(oldest);
      }
    }
  }
  cached.timeline.time(Math.max(0, timeMs / 1000), true);
  return cached.state;
}

function smooth(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function rectAt(
  start: NativeRect,
  end: NativeRect,
  progress: number,
): NativeRect {
  const t = clamp01(progress);
  return {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t,
    width: start.width + (end.width - start.width) * t,
    height: start.height + (end.height - start.height) * t,
  };
}

function drawDimOutside(
  ctx: CanvasRenderingContext2D,
  frame: NativeRect,
  hole: NativeRect,
  opacity: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.rect(frame.x, frame.y, frame.width, frame.height);
  ctx.roundRect(hole.x, hole.y, hole.width, hole.height, radius);
  ctx.fillStyle = `rgba(4, 7, 18, ${Math.max(0, Math.min(0.86, opacity)).toFixed(3)})`;
  ctx.fill('evenodd');
}

function frameRect(ctx: Parameters<NativePrimitiveHandler['layout']>[0]): NativeRect {
  return {
    x: ctx.frame.contentX,
    y: ctx.frame.contentY,
    width: ctx.frame.contentWidth,
    height: ctx.frame.contentHeight,
  };
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  rect: NativeRect,
  radius: number,
): void {
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.width, rect.height, radius);
}

// ── Target Spotlight ───────────────────────────────────────────────────────

interface SpotlightLayout {
  frame: NativeRect;
  hole: NativeRect;
  alpha: number;
  radius: number;
  accent: string;
  label: string;
}

export const targetSpotlightHandler: NativePrimitiveHandler<SpotlightLayout> = {
  entry: 'native/target-spotlight',
  layer: 'foreground',
  space: 'content',
  layout(ctx) {
    const from = varRect(ctx.vars, 'from', { x: 0.26, y: 0.24, width: 0.28, height: 0.22 });
    const to = varRect(ctx.vars, 'to', from);
    const state = sample('native/target-spotlight', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      Object.assign(v, { x: from.x, y: from.y, width: from.width, height: from.height, alpha: 0 });
      tl.to(v, { alpha: 0.64, duration: 0.24, ease: 'power2.out' }, 0.04);
      tl.to(v, {
        x: to.x, y: to.y, width: to.width, height: to.height,
        duration: Math.min(0.72, Math.max(0.28, ctx.durationMs / 1000 * 0.24)),
        ease: 'power2.inOut',
      }, 0.16);
    });
    const region = { x: state.x ?? from.x, y: state.y ?? from.y, width: state.width ?? from.width, height: state.height ?? from.height };
    return {
      frame: frameRect(ctx),
      hole: ctx.contentRect(region),
      alpha: state.alpha ?? 0,
      radius: varNumber(ctx.vars, 'radius', 14) * ctx.inverseCameraScale,
      accent: varString(ctx.vars, 'accent', '#60a5fa'),
      label: varString(ctx.vars, 'label', 'Look here'),
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    if (d.alpha <= 0.005) return;
    ctx.save();
    drawDimOutside(ctx, d.frame, d.hole, d.alpha, d.radius);
    roundedRect(ctx, d.hole, d.radius);
    ctx.strokeStyle = hexWithAlpha(d.accent, Math.min(1, d.alpha * 1.7));
    ctx.lineWidth = Math.max(1.5, 2 * (ctx.canvas.width / 1920));
    ctx.stroke();
    if (d.label) {
      const pad = 9 * (ctx.canvas.width / 1920);
      ctx.font = `600 ${14 * (ctx.canvas.width / 1920)}px Inter, system-ui, sans-serif`;
      const width = ctx.measureText(d.label).width + pad * 2;
      const height = 30 * (ctx.canvas.width / 1920);
      const x = Math.max(d.frame.x + 4, Math.min(d.hole.x, d.frame.x + d.frame.width - width - 4));
      const y = Math.max(d.frame.y + 4, d.hole.y - height - 8);
      ctx.fillStyle = 'rgba(8, 12, 24, 0.92)';
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, 7 * (ctx.canvas.width / 1920));
      ctx.fill();
      ctx.fillStyle = d.accent;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.label, x + pad, y + height / 2, width - pad * 2);
    }
    ctx.restore();
  },
};

// ── Cursor Journey ─────────────────────────────────────────────────────────

interface CursorJourneyLayout {
  start: { x: number; y: number };
  control: { x: number; y: number };
  end: { x: number; y: number };
  progress: number;
  click: number;
  accent: string;
  showTrail: boolean;
}

export const cursorJourneyHandler: NativePrimitiveHandler<CursorJourneyLayout> = {
  entry: 'native/cursor-journey',
  layer: 'foreground',
  space: 'content',
  layout(ctx) {
    const start = { x: varNumber(ctx.vars, 'startX', 0.22) / 100, y: varNumber(ctx.vars, 'startY', 0.68) / 100 };
    const control = { x: varNumber(ctx.vars, 'viaX', 0.52) / 100, y: varNumber(ctx.vars, 'viaY', 0.28) / 100 };
    const end = { x: varNumber(ctx.vars, 'targetX', 0.72) / 100, y: varNumber(ctx.vars, 'targetY', 0.44) / 100 };
    const clickAt = clamp01(varNumber(ctx.vars, 'clickAt', 0.78) / 100);
    const state = sample('native/cursor-journey', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      v.progress = 0;
      v.click = 0;
      tl.to(v, { progress: 1, duration: Math.max(0.2, ctx.durationMs / 1000 * 0.78), ease: 'power2.inOut' }, 0.08);
      const clickStart = Math.max(0.08, (ctx.durationMs / 1000) * clickAt);
      tl.to(v, { click: 1, duration: 0.12, ease: 'power2.out' }, clickStart);
      tl.to(v, { click: 0, duration: 0.55, ease: 'power2.out' }, clickStart + 0.12);
    });
    const point = (nx: number, ny: number) => ctx.contentPoint(nx, ny);
    return {
      start: point(start.x, start.y),
      control: point(control.x, control.y),
      end: point(end.x, end.y),
      progress: smooth(state.progress ?? 0),
      click: clamp01(state.click ?? 0),
      accent: varString(ctx.vars, 'accent', '#38bdf8'),
      showTrail: ctx.vars.showTrail !== false,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    const t = d.progress;
    const inv = 1920 / Math.max(1, ctx.canvas.width);
    const x = (1 - t) ** 2 * d.start.x + 2 * (1 - t) * t * d.control.x + t ** 2 * d.end.x;
    const y = (1 - t) ** 2 * d.start.y + 2 * (1 - t) * t * d.control.y + t ** 2 * d.end.y;
    ctx.save();
    if (d.showTrail) {
      ctx.beginPath();
      ctx.moveTo(d.start.x, d.start.y);
      ctx.quadraticCurveTo(d.control.x, d.control.y, d.end.x, d.end.y);
      ctx.setLineDash([8 * ctx.canvas.width / 1920, 9 * ctx.canvas.width / 1920]);
      ctx.strokeStyle = hexWithAlpha(d.accent, 0.6);
      ctx.lineWidth = 2 * ctx.canvas.width / 1920;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (d.click > 0.005) {
      ctx.beginPath();
      ctx.arc(d.end.x, d.end.y, (12 + (1 - d.click) * 42) * ctx.canvas.width / 1920, 0, Math.PI * 2);
      ctx.strokeStyle = hexWithAlpha(d.accent, d.click * 0.85);
      ctx.lineWidth = 3 * ctx.canvas.width / 1920;
      ctx.stroke();
    }
    ctx.translate(x, y);
    ctx.scale(inv, inv);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 30);
    ctx.lineTo(8, 22);
    ctx.lineTo(14, 34);
    ctx.lineTo(20, 31);
    ctx.lineTo(14, 20);
    ctx.lineTo(25, 20);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#101827';
    ctx.stroke();
    ctx.restore();
  },
};

// ── Guided Feature Sequence ────────────────────────────────────────────────

interface GuidedLayout {
  frame: NativeRect;
  hole: NativeRect;
  title: string;
  step: number;
  alpha: number;
  accent: string;
}

const GUIDED_REGIONS = ['region1', 'region2', 'region3'] as const;
const GUIDED_TITLES = ['step1', 'step2', 'step3'] as const;

export const guidedSequenceHandler: NativePrimitiveHandler<GuidedLayout> = {
  entry: 'native/guided-sequence',
  layer: 'foreground',
  space: 'content',
  layout(ctx) {
    const interval = Math.max(0.55, ctx.durationMs / 3000);
    const state = sample('native/guided-sequence', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      Object.assign(v, { step: 0, alpha: 0 });
      tl.to(v, { alpha: 1, duration: 0.18, ease: 'power2.out' }, 0.08);
      for (let step = 1; step < 3; step += 1) {
        const at = step * interval;
        tl.to(v, { alpha: 0, duration: 0.12, ease: 'power1.in' }, at);
        tl.set(v, { step }, at + 0.12);
        tl.to(v, { alpha: 1, duration: 0.18, ease: 'power2.out' }, at + 0.12);
      }
      tl.to(v, { alpha: 0, duration: 0.16, ease: 'power1.in' }, Math.max(0.2, ctx.durationMs / 1000 - 0.18));
    });
    const index = Math.max(0, Math.min(2, Math.floor(state.step ?? 0)));
    const defaults: NativeRect[] = [
      { x: 0.12, y: 0.22, width: 0.28, height: 0.22 },
      { x: 0.57, y: 0.3, width: 0.24, height: 0.2 },
      { x: 0.35, y: 0.62, width: 0.3, height: 0.16 },
    ];
    const region = varRect(ctx.vars, GUIDED_REGIONS[index], defaults[index]);
    return {
      frame: frameRect(ctx),
      hole: ctx.contentRect(region),
      title: varString(ctx.vars, GUIDED_TITLES[index], ['Choose a project', 'Adjust the settings', 'Share the result'][index]),
      step: index + 1,
      alpha: clamp01(state.alpha ?? 0),
      accent: varString(ctx.vars, 'accent', '#60a5fa'),
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    if (d.alpha < 0.005) return;
    ctx.save();
    drawDimOutside(ctx, d.frame, d.hole, 0.6 * d.alpha, 12);
    roundedRect(ctx, d.hole, 12);
    ctx.strokeStyle = hexWithAlpha(d.accent, d.alpha);
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const scale = ctx.canvas.width / 1920;
    const cardW = Math.min(440 * scale, d.frame.width * 0.42);
    const cardH = 72 * scale;
    const cardX = Math.max(d.frame.x + 8, Math.min(d.hole.x, d.frame.x + d.frame.width - cardW - 8));
    const cardY = d.hole.y + d.hole.height + 12 * scale + cardH < d.frame.y + d.frame.height
      ? d.hole.y + d.hole.height + 12 * scale
      : Math.max(d.frame.y + 8, d.hole.y - cardH - 12 * scale);
    ctx.fillStyle = 'rgba(9, 13, 25, 0.96)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 10 * scale);
    ctx.fill();
    ctx.fillStyle = d.accent;
    ctx.font = `700 ${13 * scale}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${String(d.step).padStart(2, '0')} / 03`, cardX + 14 * scale, cardY + cardH / 2);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `600 ${18 * scale}px Inter, system-ui, sans-serif`;
    ctx.fillText(d.title, cardX + 92 * scale, cardY + cardH / 2, cardW - 108 * scale);
    ctx.restore();
  },
};

// ── Shortcut Key Card ──────────────────────────────────────────────────────

interface ShortcutLayout {
  x: number;
  y: number;
  key: string;
  action: string;
  accent: string;
  alpha: number;
  scale: number;
}

export const shortcutKeyCardHandler: NativePrimitiveHandler<ShortcutLayout> = {
  entry: 'native/shortcut-key-card',
  layer: 'foreground',
  space: 'screen',
  layout(ctx) {
    const state = sample('native/shortcut-key-card', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      Object.assign(v, { alpha: 0, scale: 0.84 });
      tl.to(v, { alpha: 1, scale: 1, duration: 0.38, ease: 'back.out(1.5)' }, 0.08);
      tl.to(v, { alpha: 0, duration: 0.22, ease: 'power1.in' }, Math.max(0.42, ctx.durationMs / 1000 - 0.24));
    });
    return {
      x: ctx.canvasWidth * varNumber(ctx.vars, 'x', 0.78) / 100,
      y: ctx.canvasHeight * varNumber(ctx.vars, 'y', 0.82) / 100,
      key: varString(ctx.vars, 'key', '⌘ K'),
      action: varString(ctx.vars, 'action', 'Open command palette'),
      accent: varString(ctx.vars, 'accent', '#818cf8'),
      alpha: clamp01(state.alpha ?? 0),
      scale: state.scale ?? 0.84,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    const s = ctx.canvas.width / 1920;
    const parts = d.key.split(/\s*\+\s*|\s+/).filter(Boolean);
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.scale(s * d.scale, s * d.scale);
    ctx.globalAlpha *= d.alpha;
    ctx.font = '600 22px Inter, system-ui, sans-serif';
    const keyWidths = parts.map((part) => Math.max(42, ctx.measureText(part).width + 22));
    const keyGap = 6;
    const actionWidth = Math.max(160, ctx.measureText(d.action).width);
    const pad = 16;
    const width = pad * 2 + keyWidths.reduce((sum, item) => sum + item, 0) + keyGap * Math.max(0, parts.length - 1) + actionWidth + 18;
    const height = 58;
    ctx.fillStyle = 'rgba(10, 14, 25, 0.94)';
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-width, -height, width, height, 12);
    ctx.fill();
    ctx.stroke();
    let x = -width + pad;
    parts.forEach((part, index) => {
      const keyW = keyWidths[index];
      ctx.fillStyle = hexWithAlpha(d.accent, 0.22);
      ctx.beginPath();
      ctx.roundRect(x, -height + 11, keyW, 36, 7);
      ctx.fill();
      ctx.strokeStyle = hexWithAlpha(d.accent, 0.72);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(part, x + keyW / 2, -height / 2);
      x += keyW + keyGap;
    });
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '500 17px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(d.action, x + 5, -height / 2, actionWidth);
    ctx.restore();
  },
};

// ── Privacy Redaction ──────────────────────────────────────────────────────

interface RedactionLayout {
  rect: NativeRect;
  label: string;
  style: string;
  color: string;
}

export const privacyRedactionHandler: NativePrimitiveHandler<RedactionLayout> = {
  entry: 'native/privacy-redaction',
  layer: 'foreground',
  space: 'content',
  layout(ctx) {
    const source = varRect(ctx.vars, 'region', { x: 0.68, y: 0.08, width: 0.24, height: 0.08 });
    return {
      rect: ctx.contentRect(source),
      label: varString(ctx.vars, 'label', 'REDACTED'),
      style: varString(ctx.vars, 'style', 'solid'),
      color: varString(ctx.vars, 'color', '#10131b'),
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    const scale = ctx.canvas.width / 1920;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(d.rect.x, d.rect.y, d.rect.width, d.rect.height, 5 * scale);
    ctx.fillStyle = d.color;
    ctx.fill();
    if (d.style === 'hatch') {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(d.rect.x, d.rect.y, d.rect.width, d.rect.height, 5 * scale);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 1 * scale;
      for (let x = d.rect.x - d.rect.height; x < d.rect.x + d.rect.width; x += 12 * scale) {
        ctx.beginPath();
        ctx.moveTo(x, d.rect.y + d.rect.height);
        ctx.lineTo(x + d.rect.height, d.rect.y);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (d.label) {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = `700 ${Math.min(12 * scale, d.rect.height * 0.5)}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.label.toUpperCase(), d.rect.x + d.rect.width / 2, d.rect.y + d.rect.height / 2, d.rect.width - 8 * scale);
    }
    ctx.restore();
  },
};

// ── Comparison Wipe ────────────────────────────────────────────────────────

interface ComparisonLayout {
  width: number;
  height: number;
  progress: number;
  opacity: number;
  before: string;
  after: string;
  accent: string;
}

export const comparisonWipeHandler: NativePrimitiveHandler<ComparisonLayout> = {
  entry: 'native/comparison-wipe',
  layer: 'foreground',
  space: 'screen',
  layout(ctx) {
    const seconds = Math.max(0.1, ctx.durationMs / 1000);
    const state = sample('native/comparison-wipe', ctx.vars, ctx.durationMs, ctx.localTimeMs, (v, tl) => {
      Object.assign(v, { progress: 0, opacity: 0 });
      tl.to(v, { opacity: 1, duration: 0.2, ease: 'power2.out' }, 0.03);
      tl.to(v, { progress: 1, duration: Math.min(1.1, Math.max(0.5, seconds * 0.32)), ease: 'power2.inOut' }, 0.2);
      tl.to(v, { opacity: 0, duration: 0.22, ease: 'power1.in' }, Math.max(0.28, seconds - 0.22));
    });
    return {
      width: ctx.canvasWidth,
      height: ctx.canvasHeight,
      progress: clamp01(state.progress ?? 0),
      opacity: clamp01(state.opacity ?? 0),
      before: varString(ctx.vars, 'before', 'Before'),
      after: varString(ctx.vars, 'after', 'After'),
      accent: varString(ctx.vars, 'accent', '#60a5fa'),
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    const x = d.width * d.progress;
    const scale = d.width / 1920;
    ctx.save();
    ctx.globalAlpha *= d.opacity;
    ctx.shadowColor = hexWithAlpha(d.accent, 0.75);
    ctx.shadowBlur = 16 * scale;
    ctx.fillStyle = '#fff';
    ctx.fillRect(x - scale, 0, 2 * scale, d.height);
    ctx.shadowBlur = 0;
    const pill = (label: string, centerX: number) => {
      if (!label) return;
      ctx.font = `700 ${13 * scale}px Inter, system-ui, sans-serif`;
      const textW = ctx.measureText(label).width;
      const w = textW + 24 * scale;
      const h = 30 * scale;
      const left = Math.max(8 * scale, Math.min(d.width - w - 8 * scale, centerX - w / 2));
      ctx.fillStyle = 'rgba(5, 9, 18, 0.86)';
      ctx.beginPath();
      ctx.roundRect(left, 22 * scale, w, h, 15 * scale);
      ctx.fill();
      ctx.fillStyle = d.accent;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label.toUpperCase(), left + w / 2, 37 * scale);
    };
    pill(d.before, x / 2);
    pill(d.after, x + (d.width - x) / 2);
    ctx.restore();
  },
};
