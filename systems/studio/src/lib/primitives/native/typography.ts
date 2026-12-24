/**
 * GSAP-driven title primitives inspired by HyperFrames typography components.
 *
 * GSAP timelines are paused and sampled at clip-local time. They never play on
 * a clock, so scrubbing, preview and export evaluate the same frame.
 */

import { gsap } from 'gsap';
import type { NativePrimitiveHandler } from './types';
import {
  clamp01,
  hexWithAlpha,
  varNumber,
  varString,
} from './types';

type NumericState = Record<string, number>;
interface TimelineState {
  timeline: gsap.core.Timeline;
  state: NumericState;
}

const TIMELINES = new Map<string, TimelineState>();
const TIMELINE_CACHE_LIMIT = 96;

function timelineState(
  entry: string,
  vars: Record<string, unknown>,
  durationMs: number,
  build: (state: NumericState, timeline: gsap.core.Timeline) => void,
  localTimeMs: number,
): NumericState {
  const key = `${entry}:${durationMs}:${JSON.stringify(vars)}`;
  let cached = TIMELINES.get(key);
  if (!cached) {
    const state: NumericState = {};
    const timeline = gsap.timeline({ paused: true });
    build(state, timeline);
    cached = { state, timeline };
    TIMELINES.set(key, cached);
    if (TIMELINES.size > TIMELINE_CACHE_LIMIT) {
      const oldestKey = TIMELINES.keys().next().value;
      if (oldestKey) {
        TIMELINES.get(oldestKey)?.timeline.kill();
        TIMELINES.delete(oldestKey);
      }
    }
  }
  cached.timeline.time(Math.max(0, localTimeMs / 1000), true);
  return cached.state;
}

function family(vars: Record<string, unknown>): string {
  switch (varString(vars, 'font', 'sans')) {
    case 'serif':
      return 'Georgia, "Times New Roman", serif';
    case 'mono':
      return 'ui-monospace, "SFMono-Regular", Consolas, monospace';
    default:
      return 'Inter, system-ui, sans-serif';
  }
}

function fontSize(
  vars: Record<string, unknown>,
  canvasHeight: number,
  fallbackPercent: number,
): number {
  return Math.max(
    18,
    Math.min(
      canvasHeight * 0.32,
      canvasHeight * varNumber(vars, 'size', fallbackPercent) / 100,
    ),
  );
}

function fitSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  preferred: number,
  maxWidth: number,
  weight: number,
  fontFamily: string,
): number {
  let result = preferred;
  while (result > 18) {
    ctx.font = `${weight} ${result}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    result -= 2;
  }
  return result;
}

function trackedWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  tracking: number,
): number {
  return ctx.measureText(text).width + Math.max(0, text.length - 1) * tracking;
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number,
): void {
  const previousAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  let nextX = x - trackedWidth(ctx, text, tracking) / 2;
  for (const character of text) {
    ctx.fillText(character, nextX, y);
    nextX += ctx.measureText(character).width + tracking;
  }
  ctx.textAlign = previousAlign;
}

function alpha(value: number): number {
  return clamp01(value);
}

// ── Titlecard Lockup ────────────────────────────────────────────────────────

interface TitlecardLayout {
  wordmark: string;
  kicker: string;
  label: string;
  accent: string;
  fontFamily: string;
  fontSize: number;
  centerX: number;
  centerY: number;
  kickerAlpha: number;
  kickerY: number;
  titleAlpha: number;
  titleScale: number;
  rule: number;
  labelAlpha: number;
  labelY: number;
  showRule: boolean;
}

export const titlecardLockupHandler: NativePrimitiveHandler<TitlecardLayout> = {
  entry: 'native/titlecard-lockup',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const wordmark = varString(ctx.vars, 'wordmark', 'A NEW CHAPTER');
    const kicker = varString(ctx.vars, 'kicker', 'INTRODUCING');
    const label = varString(ctx.vars, 'label', 'MADE TO MOVE');
    const font = family(ctx.vars);
    const state = timelineState(
      'native/titlecard-lockup',
      ctx.vars,
      ctx.durationMs,
      (value, timeline) => {
        Object.assign(value, {
          kickerAlpha: 0,
          kickerY: -18,
          titleAlpha: 0,
          titleScale: 0.96,
          rule: 0,
          labelAlpha: 0,
          labelY: 10,
        });
        timeline.fromTo(
          value,
          { kickerAlpha: 0, kickerY: -18 },
          {
            kickerAlpha: 1,
            kickerY: 0,
            duration: 0.42,
            ease: 'power2.out',
            immediateRender: false,
          },
          0.08,
        );
        timeline.fromTo(
          value,
          { titleAlpha: 0, titleScale: 0.96 },
          {
            titleAlpha: 1,
            titleScale: 1,
            duration: 0.78,
            ease: 'power3.out',
            immediateRender: false,
          },
          0.3,
        );
        timeline.fromTo(
          value,
          { rule: 0 },
          { rule: 1, duration: 0.48, ease: 'power2.inOut', immediateRender: false },
          0.92,
        );
        timeline.fromTo(
          value,
          { labelAlpha: 0, labelY: 10 },
          {
            labelAlpha: 1,
            labelY: 0,
            duration: 0.36,
            ease: 'power2.out',
            immediateRender: false,
          },
          1.28,
        );
      },
      ctx.localTimeMs,
    );
    return {
      wordmark,
      kicker,
      label,
      accent: varString(ctx.vars, 'accent', '#818cf8'),
      fontFamily: font,
      fontSize: fontSize(ctx.vars, ctx.canvasHeight, 17),
      centerX: ctx.canvasWidth / 2,
      centerY: ctx.canvasHeight / 2,
      kickerAlpha: state.kickerAlpha ?? 0,
      kickerY: state.kickerY ?? -18,
      titleAlpha: state.titleAlpha ?? 0,
      titleScale: state.titleScale ?? 0.96,
      rule: state.rule ?? 0,
      labelAlpha: state.labelAlpha ?? 0,
      labelY: state.labelY ?? 10,
      showRule: varString(ctx.vars, 'rule', 'show') !== 'hide',
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (d.kicker) {
      const kickerSize = Math.max(12, d.fontSize * 0.16);
      ctx.globalAlpha *= alpha(d.kickerAlpha);
      ctx.font = `600 ${kickerSize}px ui-monospace, Consolas, monospace`;
      ctx.fillStyle = 'rgba(248, 250, 252, 0.66)';
      drawTrackedText(ctx, d.kicker.toUpperCase(), d.centerX, d.centerY - d.fontSize * 0.92 + d.kickerY, kickerSize * 0.18);
    }

    ctx.globalAlpha = op.opacity * alpha(d.titleAlpha);
    ctx.translate(d.centerX, d.centerY);
    ctx.scale(d.titleScale, d.titleScale);
    const fitted = fitSize(ctx, d.wordmark, d.fontSize, ctx.canvas.width * 0.88, 700, d.fontFamily);
    ctx.font = `700 ${fitted}px ${d.fontFamily}`;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(d.wordmark, 0, 0, ctx.canvas.width * 0.9);
    ctx.restore();

    ctx.save();
    if (d.showRule && d.rule > 0) {
      const ruleWidth = ctx.canvas.width * 0.34 * alpha(d.rule);
      ctx.globalAlpha *= alpha(d.rule);
      ctx.fillStyle = hexWithAlpha(d.accent, 0.82);
      ctx.fillRect(d.centerX - ruleWidth / 2, d.centerY + d.fontSize * 0.58, ruleWidth, Math.max(1.5, d.fontSize * 0.012));
    }
    if (d.label) {
      const labelSize = Math.max(11, d.fontSize * 0.12);
      ctx.globalAlpha = op.opacity * alpha(d.labelAlpha);
      ctx.font = `600 ${labelSize}px ui-monospace, Consolas, monospace`;
      ctx.fillStyle = 'rgba(248, 250, 252, 0.7)';
      ctx.textBaseline = 'middle';
      drawTrackedText(ctx, d.label.toUpperCase(), d.centerX, d.centerY + d.fontSize * 0.96 + d.labelY, labelSize * 0.1);
    }
    ctx.restore();
  },
};

// ── Per Word Rise ───────────────────────────────────────────────────────────

interface RiseUnit {
  text: string;
  y: number;
  opacity: number;
  blur: number;
}

interface PerWordRiseLayout {
  units: RiseUnit[];
  accent: string;
  fontFamily: string;
  fontSize: number;
  centerX: number;
  centerY: number;
  gap: number;
}

export const perWordRiseHandler: NativePrimitiveHandler<PerWordRiseLayout> = {
  entry: 'native/per-word-rise',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const text = varString(ctx.vars, 'text', 'WORDS IN MOTION').trim();
    const split = varString(ctx.vars, 'split', 'word');
    const units = split === 'char' ? Array.from(text) : text.split(/\s+/).filter(Boolean);
    const stagger = split === 'char' ? 0.045 : 0.15;
    const riseDuration = Math.min(0.62, Math.max(0.3, ctx.durationMs / 1000 / 3));
    const state = timelineState(
      'native/per-word-rise',
      ctx.vars,
      ctx.durationMs,
      (value, timeline) => {
        units.forEach((_unit, index) => {
          value[`y${index}`] = 46;
          value[`a${index}`] = 0;
          value[`b${index}`] = 5;
          timeline.fromTo(
            value,
            { [`y${index}`]: 46, [`a${index}`]: 0, [`b${index}`]: 5 },
            {
              [`y${index}`]: 0,
              [`a${index}`]: 1,
              [`b${index}`]: 0,
              duration: riseDuration,
              ease: 'power3.out',
              immediateRender: false,
            },
            0.12 + index * stagger,
          );
        });
      },
      ctx.localTimeMs,
    );
    return {
      units: units.map((unit, index) => ({
        text: unit,
        y: state[`y${index}`] ?? 46,
        opacity: state[`a${index}`] ?? 0,
        blur: state[`b${index}`] ?? 5,
      })),
      accent: varString(ctx.vars, 'accent', '#a5b4fc'),
      fontFamily: family(ctx.vars),
      fontSize: fontSize(ctx.vars, ctx.canvasHeight, 13),
      centerX: ctx.canvasWidth / 2,
      centerY: ctx.canvasHeight / 2,
      gap: fontSize(ctx.vars, ctx.canvasHeight, 13) * (split === 'char' ? 0.02 : 0.22),
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    const words = d.units;
    const baseSize = fitSize(
      ctx,
      words.map((unit) => unit.text).join(d.gap < d.fontSize * 0.1 ? '' : ' '),
      d.fontSize,
      ctx.canvas.width * 0.88,
      750,
      d.fontFamily,
    );
    ctx.font = `750 ${baseSize}px ${d.fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const widths = words.map((unit) => ctx.measureText(unit.text).width);
    const totalWidth = widths.reduce((sum, width) => sum + width, 0) + d.gap * Math.max(0, words.length - 1);
    let x = d.centerX - totalWidth / 2;
    words.forEach((unit, index) => {
      ctx.save();
      ctx.globalAlpha *= alpha(unit.opacity);
      if ('filter' in ctx) ctx.filter = `blur(${Math.max(0, unit.blur)}px)`;
      ctx.fillStyle = d.accent;
      ctx.fillText(unit.text, x, d.centerY + unit.y);
      ctx.restore();
      x += widths[index] + d.gap;
    });
    ctx.restore();
  },
};

// ── Kinetic Word Swap ───────────────────────────────────────────────────────

interface KineticWordSwapLayout {
  prefix: string;
  suffix: string;
  words: string[];
  slot: number;
  accent: string;
  fontFamily: string;
  fontSize: number;
  centerX: number;
  centerY: number;
}

export const kineticWordSwapHandler: NativePrimitiveHandler<KineticWordSwapLayout> = {
  entry: 'native/kinetic-word-swap',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const words = varString(ctx.vars, 'options', 'faster,smarter,together')
      .split(',')
      .map((word) => word.trim())
      .filter(Boolean)
      .slice(0, 8);
    if (words.length === 0) words.push('together');
    const travelDuration = Math.min(2.4, Math.max(0.8, ctx.durationMs / 1000 * 0.62));
    const state = timelineState(
      'native/kinetic-word-swap',
      ctx.vars,
      ctx.durationMs,
      (value, timeline) => {
        value.slot = 0;
        words.slice(1).forEach((_word, index) => {
          timeline.to(
            value,
            {
              slot: index + 1,
              duration: travelDuration / Math.max(1, words.length - 1),
              ease: 'power2.inOut',
            },
            0.55 + (travelDuration / Math.max(1, words.length - 1)) * index,
          );
        });
      },
      ctx.localTimeMs,
    );
    return {
      prefix: varString(ctx.vars, 'prefix', 'Make'),
      suffix: varString(ctx.vars, 'suffix', ''),
      words,
      slot: state.slot ?? 0,
      accent: varString(ctx.vars, 'accent', '#a5b4fc'),
      fontFamily: family(ctx.vars),
      fontSize: fontSize(ctx.vars, ctx.canvasHeight, 12),
      centerX: ctx.canvasWidth / 2,
      centerY: ctx.canvasHeight / 2,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    const maxWord = d.words.reduce((longest, word) => word.length > longest.length ? word : longest, '');
    const complete = `${d.prefix} ${maxWord} ${d.suffix}`.trim();
    const size = fitSize(ctx, complete, d.fontSize, ctx.canvas.width * 0.9, 720, d.fontFamily);
    ctx.font = `720 ${size}px ${d.fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const prefix = d.prefix ? `${d.prefix} ` : '';
    const suffix = d.suffix ? ` ${d.suffix}` : '';
    const prefixWidth = ctx.measureText(prefix).width;
    const slotWidth = ctx.measureText(maxWord).width;
    const suffixWidth = ctx.measureText(suffix).width;
    const x = d.centerX - (prefixWidth + slotWidth + suffixWidth) / 2;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(prefix, x, d.centerY);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + prefixWidth, d.centerY - size * 0.64, slotWidth, size * 1.28);
    ctx.clip();
    d.words.forEach((word, index) => {
      const y = d.centerY + (index - d.slot) * size * 1.18;
      const distance = Math.abs(index - d.slot);
      ctx.globalAlpha = Math.max(0, 1 - distance * 1.4);
      ctx.fillStyle = index === Math.round(d.slot) ? d.accent : '#f8fafc';
      ctx.fillText(word, x + prefixWidth, y, slotWidth);
    });
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(suffix, x + prefixWidth + slotWidth, d.centerY);
    ctx.restore();
  },
};

// ── Scramble Reveal ─────────────────────────────────────────────────────────

const SCRAMBLE_GLYPHS = 'ABCDEFGHJKLMNPRSTUVWXYZ23456789';

function deterministicGlyph(glyphIndex: number, seed: number): string {
  let value = Math.imul(glyphIndex + 1, 0x45d9f3b) ^ Math.imul(seed + 17, 0x119de1f3);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  value ^= value >>> 16;
  const index = ((value % SCRAMBLE_GLYPHS.length) + SCRAMBLE_GLYPHS.length) % SCRAMBLE_GLYPHS.length;
  return SCRAMBLE_GLYPHS[index];
}

interface ScrambleRevealLayout {
  text: string;
  resolved: number;
  accent: string;
  style: string;
  fontFamily: string;
  fontSize: number;
  centerX: number;
  centerY: number;
  seed: number;
}

export const scrambleRevealHandler: NativePrimitiveHandler<ScrambleRevealLayout> = {
  entry: 'native/scramble-reveal',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const text = varString(ctx.vars, 'text', 'MAKE IT CLEAR').toUpperCase();
    const state = timelineState(
      'native/scramble-reveal',
      ctx.vars,
      ctx.durationMs,
      (value, timeline) => {
        value.resolved = 0;
        timeline.fromTo(
          value,
          { resolved: 0 },
          {
            resolved: text.length,
            duration: Math.min(1.8, Math.max(0.65, ctx.durationMs / 1000 * 0.62)),
            ease: 'none',
            immediateRender: false,
          },
          0.18,
        );
      },
      ctx.localTimeMs,
    );
    let seed = 0;
    for (const char of text) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) | 0;
    return {
      text,
      resolved: state.resolved ?? 0,
      accent: varString(ctx.vars, 'accent', '#a5b4fc'),
      style: varString(ctx.vars, 'style', 'clean'),
      fontFamily: family(ctx.vars),
      fontSize: fontSize(ctx.vars, ctx.canvasHeight, 13),
      centerX: ctx.canvasWidth / 2,
      centerY: ctx.canvasHeight / 2,
      seed,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    const monospace = d.style === 'terminal';
    const font = monospace ? 'ui-monospace, Consolas, monospace' : d.fontFamily;
    const size = fitSize(ctx, d.text, d.fontSize, ctx.canvas.width * 0.88, monospace ? 650 : 760, font);
    ctx.font = `${monospace ? 650 : 760} ${size}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const visible = Array.from(d.text).map((character, index) => {
      if (character === ' ') return ' ';
      const progress = d.resolved - index;
      if (progress >= 1) return character;
      if (progress <= 0) return deterministicGlyph(index, d.seed);
      const phase = Math.floor((1 - progress) * 5);
      return deterministicGlyph(index + phase * d.text.length, d.seed);
    }).join('');
    const display = d.style === 'terminal' ? `>_ ${visible}` : visible;
    if (d.style === 'terminal') {
      const width = Math.min(ctx.canvas.width * 0.9, ctx.measureText(display).width + size * 1.4);
      const height = size * 1.8;
      ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
      ctx.strokeStyle = hexWithAlpha(d.accent, 0.55);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(d.centerX - width / 2, d.centerY - height / 2, width, height, 12);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = d.accent;
    ctx.fillText(display, d.centerX, d.centerY, ctx.canvas.width * 0.88);
    ctx.restore();
  },
};

// ── Marker Highlight ────────────────────────────────────────────────────────

interface MarkerHighlightLayout {
  text: string;
  emphasis: string;
  style: string;
  marker: number;
  accent: string;
  fontFamily: string;
  fontSize: number;
  centerX: number;
  centerY: number;
  opacity: number;
}

export const markerHighlightHandler: NativePrimitiveHandler<MarkerHighlightLayout> = {
  entry: 'native/marker-highlight',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const state = timelineState(
      'native/marker-highlight',
      ctx.vars,
      ctx.durationMs,
      (value, timeline) => {
        value.opacity = 0;
        value.marker = 0;
        timeline.fromTo(
          value,
          { opacity: 0 },
          { opacity: 1, duration: 0.42, ease: 'power2.out', immediateRender: false },
          0.12,
        );
        timeline.fromTo(
          value,
          { marker: 0 },
          { marker: 1, duration: 0.58, ease: 'power2.out', immediateRender: false },
          Math.min(0.95, ctx.durationMs / 1000 * 0.28),
        );
      },
      ctx.localTimeMs,
    );
    return {
      text: varString(ctx.vars, 'text', 'Make the next move'),
      emphasis: varString(ctx.vars, 'emphasis', 'next'),
      style: varString(ctx.vars, 'style', 'underline'),
      marker: state.marker ?? 0,
      accent: varString(ctx.vars, 'accent', '#a5b4fc'),
      fontFamily: family(ctx.vars),
      fontSize: fontSize(ctx.vars, ctx.canvasHeight, 12),
      centerX: ctx.canvasWidth / 2,
      centerY: ctx.canvasHeight / 2,
      opacity: state.opacity ?? 0,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    const size = fitSize(ctx, d.text, d.fontSize, ctx.canvas.width * 0.88, 720, d.fontFamily);
    ctx.font = `720 ${size}px ${d.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const wholeWidth = ctx.measureText(d.text).width;
    const left = d.centerX - wholeWidth / 2;
    const matchIndex = d.emphasis ? d.text.toLowerCase().indexOf(d.emphasis.toLowerCase()) : -1;
    const found = matchIndex >= 0;
    const beforeWidth = found ? ctx.measureText(d.text.slice(0, matchIndex)).width : 0;
    const emphasisWidth = found ? ctx.measureText(d.text.slice(matchIndex, matchIndex + d.emphasis.length)).width : 0;
    const markerProgress = alpha(d.marker);

    if (found && markerProgress > 0) {
      ctx.save();
      ctx.globalAlpha *= markerProgress * 0.72;
      ctx.strokeStyle = d.accent;
      ctx.fillStyle = hexWithAlpha(d.accent, 0.28);
      ctx.lineWidth = Math.max(3, size * 0.11);
      const x = left + beforeWidth;
      const y = d.centerY + size * 0.35;
      if (d.style === 'highlight') {
        ctx.fillRect(x - 3, d.centerY - size * 0.43, (emphasisWidth + 6) * markerProgress, size * 0.86);
      } else if (d.style === 'circle') {
        ctx.beginPath();
        ctx.ellipse(x + emphasisWidth / 2, d.centerY, emphasisWidth * 0.64, size * 0.64, -0.04, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * markerProgress);
        ctx.stroke();
      } else if (d.style === 'scribble') {
        ctx.beginPath();
        ctx.moveTo(x, y);
        const points = 16;
        for (let index = 1; index <= Math.floor(points * markerProgress); index += 1) {
          const t = index / points;
          ctx.lineTo(x + emphasisWidth * t, y + Math.sin(t * Math.PI * 8) * size * 0.045);
        }
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + emphasisWidth * markerProgress, y + Math.sin(markerProgress * Math.PI * 2) * size * 0.04);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.globalAlpha *= alpha(d.opacity);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(d.text, d.centerX, d.centerY, ctx.canvas.width * 0.9);
    ctx.restore();
  },
};
