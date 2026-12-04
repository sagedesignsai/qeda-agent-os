/**
 * lib/studio/primitives/native/demo-overlay.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Product-demo overlay native primitives:
 *   - `native/click-ripple`
 *   - `native/cursor-emphasis`
 *   - `native/anchored-callout`
 *   - `native/focus-dim`
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { NativePoint, NativePrimitiveHandler, NativeRect } from './types';
import {
  clamp01,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  hexWithAlpha,
  varBoolean,
  varNumber,
  varPercent,
  varRect,
  varString,
} from './types';

// ── 1. Click Ripple ──────────────────────────────────────────────────────────

export interface ClickRippleLayout {
  center: NativePoint;
  ring1Radius: number;
  ring1Alpha: number;
  ring2Radius: number;
  ring2Alpha: number;
  dotRadius: number;
  dotAlpha: number;
  accent: string;
}

export const clickRippleHandler: NativePrimitiveHandler<ClickRippleLayout> = {
  entry: 'native/click-ripple',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const tx = varPercent(ctx.vars, 'targetX', 0.5);
    const ty = varPercent(ctx.vars, 'targetY', 0.5);
    const maxRadius = varNumber(ctx.vars, 'radius', 48);
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const center = ctx.contentPoint(tx, ty);

    const p = ctx.progress;
    const r1 = easeOutCubic(p);
    const r2 = easeOutCubic(clamp01((p - 0.18) / 0.82));
    const fade1 = 1 - clamp01(p);
    const fade2 = p > 0.18 ? 1 - clamp01((p - 0.18) / 0.82) : 0;
    const pressPulse = p < 0.25 ? 1 - 0.35 * Math.sin((p / 0.25) * Math.PI) : 1;

    return {
      center,
      ring1Radius: 6 + r1 * maxRadius,
      ring1Alpha: fade1 * 0.85,
      ring2Radius: 4 + r2 * maxRadius * 0.78,
      ring2Alpha: fade2 * 0.6,
      dotRadius: 6 * pressPulse,
      dotAlpha: clamp01(1 - p * 0.85),
      accent,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    if (d.ring1Alpha > 0.01) {
      ctx.beginPath();
      ctx.arc(d.center.x, d.center.y, d.ring1Radius, 0, Math.PI * 2);
      ctx.strokeStyle = hexWithAlpha(d.accent, d.ring1Alpha);
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (d.ring2Alpha > 0.01) {
      ctx.beginPath();
      ctx.arc(d.center.x, d.center.y, d.ring2Radius, 0, Math.PI * 2);
      ctx.strokeStyle = hexWithAlpha(d.accent, d.ring2Alpha);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (d.dotAlpha > 0.01) {
      ctx.beginPath();
      ctx.arc(d.center.x, d.center.y, d.dotRadius, 0, Math.PI * 2);
      ctx.fillStyle = hexWithAlpha(d.accent, d.dotAlpha * 0.9);
      ctx.fill();
    }
    ctx.restore();
  },
};

// ── 2. Cursor Emphasis ───────────────────────────────────────────────────────

export interface CursorEmphasisLayout {
  position: NativePoint;
  scale: number;
  haloRadius: number;
  haloAlpha: number;
  clicking: boolean;
  cursorStyle: 'pointer' | 'spotlight';
  accent: string;
  label: string;
}

export const cursorEmphasisHandler: NativePrimitiveHandler<CursorEmphasisLayout> = {
  entry: 'native/cursor-emphasis',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const startX = varPercent(ctx.vars, 'startX', 0.3);
    const startY = varPercent(ctx.vars, 'startY', 0.65);
    const targetX = varPercent(ctx.vars, 'targetX', 0.55);
    const targetY = varPercent(ctx.vars, 'targetY', 0.45);
    const clickAtPct = varPercent(ctx.vars, 'clickAt', 0.65);
    const baseScale = varNumber(ctx.vars, 'scale', 1.4);
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const label = varString(ctx.vars, 'label', '');
    const styleRaw = varString(ctx.vars, 'cursorStyle', 'pointer');
    const cursorStyle = styleRaw === 'spotlight' ? 'spotlight' : 'pointer';

    const travelEnd = Math.max(0.15, clickAtPct - 0.1);
    const travelT = easeInOutCubic(clamp01(ctx.progress / travelEnd));
    const nx = startX + (targetX - startX) * travelT;
    const ny = startY + (targetY - startY) * travelT;
    const position = ctx.contentPoint(nx, ny);

    const clickWindow = 0.14;
    const clickDelta = Math.abs(ctx.progress - clickAtPct);
    const clicking = clickDelta <= clickWindow;
    const pressFactor = clicking
      ? 1 - 0.22 * (1 - clickDelta / clickWindow)
      : 1;

    return {
      position,
      scale: baseScale * pressFactor,
      haloRadius: 24 * baseScale,
      haloAlpha: clicking ? 0.5 : 0.24,
      clicking,
      cursorStyle,
      accent,
      label,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    ctx.translate(d.position.x, d.position.y);

    // Spotlight halo behind cursor
    if (d.cursorStyle === 'spotlight' || d.clicking) {
      ctx.beginPath();
      ctx.arc(0, 0, d.haloRadius, 0, Math.PI * 2);
      ctx.fillStyle = hexWithAlpha(d.accent, d.haloAlpha);
      ctx.fill();
    }

    // Vector pointer cursor
    ctx.save();
    ctx.scale(d.scale, d.scale);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 22);
    ctx.lineTo(6, 17);
    ctx.lineTo(10, 26);
    ctx.lineTo(14, 24);
    ctx.lineTo(10, 15);
    ctx.lineTo(17, 15);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#0f172a';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // Optional attached badge label
    if (d.label) {
      const padX = 10;
      const boxX = 18 * d.scale;
      const boxY = -8;
      ctx.font = '600 13px Inter, system-ui, sans-serif';
      const textW = ctx.measureText?.(d.label)?.width ?? d.label.length * 7.5;
      const boxW = textW + padX * 2;
      const boxH = 26;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 8);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fill();
      ctx.strokeStyle = hexWithAlpha(d.accent, 0.7);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(d.label, boxX + padX, boxY + boxH / 2);
    }

    ctx.restore();
  },
};

// ── 3. Anchored Callout ──────────────────────────────────────────────────────

export interface AnchoredCalloutLayout {
  anchorCenter: NativePoint;
  cardRect: NativeRect;
  arrowFrom: NativePoint;
  arrowTo: NativePoint;
  title: string;
  body: string;
  accent: string;
  style: 'dark' | 'light' | 'accent';
  showArrow: boolean;
  enterScale: number;
  enterAlpha: number;
}

export const anchoredCalloutHandler: NativePrimitiveHandler<AnchoredCalloutLayout> = {
  entry: 'native/anchored-callout',
  layer: 'overlay',
  space: 'screen',
  layout(ctx) {
    const anchorNorm = varRect(ctx.vars, 'anchorRect', {
      x: 0.4,
      y: 0.4,
      width: 0.2,
      height: 0.14,
    });
    const title = varString(ctx.vars, 'title', 'Key action');
    const body = varString(ctx.vars, 'body', 'Click to trigger the workflow.');
    const side = varString(ctx.vars, 'side', 'right');
    const styleRaw = varString(ctx.vars, 'style', 'dark');
    const style =
      styleRaw === 'light' || styleRaw === 'accent' ? styleRaw : 'dark';
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const showArrow = varBoolean(ctx.vars, 'arrow', true);

    const anchorScreen = ctx.contentRect(anchorNorm);
    const anchorCenter = {
      x: anchorScreen.x + anchorScreen.width / 2,
      y: anchorScreen.y + anchorScreen.height / 2,
    };

    const cardW = 248;
    const cardH = body ? 78 : 48;
    const gap = 22;

    let cardX = anchorScreen.x + anchorScreen.width + gap;
    let cardY = anchorCenter.y - cardH / 2;
    let arrowTo: NativePoint = {
      x: anchorScreen.x + anchorScreen.width,
      y: anchorCenter.y,
    };
    let arrowFrom: NativePoint = { x: cardX, y: anchorCenter.y };

    if (side === 'left') {
      cardX = anchorScreen.x - gap - cardW;
      arrowTo = { x: anchorScreen.x, y: anchorCenter.y };
      arrowFrom = { x: cardX + cardW, y: anchorCenter.y };
    } else if (side === 'top') {
      cardX = anchorCenter.x - cardW / 2;
      cardY = anchorScreen.y - gap - cardH;
      arrowTo = { x: anchorCenter.x, y: anchorScreen.y };
      arrowFrom = { x: anchorCenter.x, y: cardY + cardH };
    } else if (side === 'bottom') {
      cardX = anchorCenter.x - cardW / 2;
      cardY = anchorScreen.y + anchorScreen.height + gap;
      arrowTo = {
        x: anchorCenter.x,
        y: anchorScreen.y + anchorScreen.height,
      };
      arrowFrom = { x: anchorCenter.x, y: cardY };
    }

    // Clamp card inside canvas viewport with safe margin
    const margin = 16;
    cardX = Math.max(margin, Math.min(ctx.canvasWidth - cardW - margin, cardX));
    cardY = Math.max(margin, Math.min(ctx.canvasHeight - cardH - margin, cardY));

    const enterT = clamp01(ctx.progress / 0.16);
    const exitT = clamp01((1 - ctx.progress) / 0.14);
    const enterAlpha = Math.min(easeOutCubic(enterT), easeOutCubic(exitT));
    const enterScale = 0.92 + 0.08 * easeOutBack(enterT);

    return {
      anchorCenter,
      cardRect: { x: cardX, y: cardY, width: cardW, height: cardH },
      arrowFrom,
      arrowTo,
      title,
      body,
      accent,
      style,
      showArrow,
      enterScale,
      enterAlpha,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    if (d.enterAlpha <= 0.01) return;

    ctx.save();
    ctx.globalAlpha *= d.enterAlpha;

    // Leader line + dot
    if (d.showArrow) {
      ctx.beginPath();
      ctx.moveTo(d.arrowFrom.x, d.arrowFrom.y);
      ctx.lineTo(d.arrowTo.x, d.arrowTo.y);
      ctx.strokeStyle = d.accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(d.arrowTo.x, d.arrowTo.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = d.accent;
      ctx.fill();
    }

    const { x, y, width, height } = d.cardRect;
    const cx = x + width / 2;
    const cy = y + height / 2;
    ctx.translate(cx, cy);
    ctx.scale(d.enterScale, d.enterScale);
    ctx.translate(-cx, -cy);

    const bg =
      d.style === 'light'
        ? 'rgba(248, 250, 252, 0.96)'
        : d.style === 'accent'
          ? hexWithAlpha(d.accent, 0.95)
          : 'rgba(15, 23, 42, 0.94)';
    const titleColor = d.style === 'light' ? '#0f172a' : '#ffffff';
    const bodyColor =
      d.style === 'light'
        ? '#475569'
        : d.style === 'accent'
          ? 'rgba(255,255,255,0.9)'
          : '#cbd5e1';

    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 12);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = d.style === 'accent' ? '#ffffff' : d.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 14px Inter, system-ui, sans-serif';
    ctx.fillStyle = titleColor;
    ctx.fillText(d.title, x + 14, y + 12, width - 28);

    if (d.body) {
      ctx.font = '400 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = bodyColor;
      ctx.fillText(d.body, x + 14, y + 36, width - 28);
    }

    ctx.restore();
  },
};

// ── 4. Focus Dim ─────────────────────────────────────────────────────────────

export interface FocusDimLayout {
  backdropRect: NativeRect;
  holeRect: NativeRect;
  radius: number;
  dimAlpha: number;
  accent: string;
  showBorder: boolean;
}

export const focusDimHandler: NativePrimitiveHandler<FocusDimLayout> = {
  entry: 'native/focus-dim',
  layer: 'overlay',
  space: 'content',
  layout(ctx) {
    const region = varRect(ctx.vars, 'region', {
      x: 0.25,
      y: 0.25,
      width: 0.5,
      height: 0.45,
    });
    const dim = varPercent(ctx.vars, 'dim', 0.65);
    const radius = varNumber(ctx.vars, 'radius', 14);
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const showBorder = varBoolean(ctx.vars, 'showBorder', true);

    const enterT = clamp01(ctx.progress / 0.15);
    const exitT = clamp01((1 - ctx.progress) / 0.15);
    const envelope = Math.min(easeOutCubic(enterT), easeOutCubic(exitT));

    const holeRect = ctx.contentRect(region);
    return {
      backdropRect: {
        x: ctx.frame.contentX,
        y: ctx.frame.contentY,
        width: ctx.frame.contentWidth,
        height: ctx.frame.contentHeight,
      },
      holeRect,
      radius,
      dimAlpha: clamp01(dim) * envelope,
      accent,
      showBorder,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    if (d.dimAlpha <= 0.005) return;
    ctx.save();

    // Even-odd cutout over the content area
    ctx.beginPath();
    ctx.rect(
      d.backdropRect.x,
      d.backdropRect.y,
      d.backdropRect.width,
      d.backdropRect.height,
    );
    ctx.roundRect(
      d.holeRect.x,
      d.holeRect.y,
      d.holeRect.width,
      d.holeRect.height,
      d.radius,
    );
    ctx.fillStyle = `rgba(2, 6, 23, ${d.dimAlpha.toFixed(3)})`;
    ctx.fill('evenodd');

    if (d.showBorder) {
      ctx.beginPath();
      ctx.roundRect(
        d.holeRect.x,
        d.holeRect.y,
        d.holeRect.width,
        d.holeRect.height,
        d.radius,
      );
      ctx.strokeStyle = hexWithAlpha(d.accent, Math.min(1, d.dimAlpha * 1.4));
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.restore();
  },
};
