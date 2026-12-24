/**
 * lib/studio/primitives/native/stage-guides.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Stage & guide native primitives:
 *   - `native/browser-stage` (token-native browser/window/phone stage)
 *   - `native/safe-area`     (screen-space social crop & safe-area guide)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { NativePrimitiveHandler, NativeRect } from './types';
import {
  clamp01,
  easeOutCubic,
  hexWithAlpha,
  varBoolean,
  varPercent,
  varString,
} from './types';

// ── 9. Browser / App Stage ───────────────────────────────────────────────────

export interface BrowserStageLayout {
  stageRect: NativeRect;
  chrome: 'browser' | 'window' | 'phone';
  title: string;
  accent: string;
  surface: string;
  showShadow: boolean;
  settleScale: number;
  alpha: number;
}

export const browserStageHandler: NativePrimitiveHandler<BrowserStageLayout> = {
  entry: 'native/browser-stage',
  layer: 'background',
  space: 'content',
  layout(ctx) {
    const chromeRaw = varString(ctx.vars, 'chrome', 'browser');
    const chrome =
      chromeRaw === 'window' || chromeRaw === 'phone' ? chromeRaw : 'browser';
    const title = varString(ctx.vars, 'title', 'app.qeda.dev');
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const surface = varString(ctx.vars, 'surface', '#0f172a');
    const showShadow = varBoolean(ctx.vars, 'shadow', true);

    const pad = chrome === 'phone' ? 28 : 18;
    const headerExtra = chrome === 'phone' ? 14 : 36;
    const settleT = easeOutCubic(clamp01(ctx.progress / 0.18));

    return {
      stageRect: {
        x: ctx.frame.x - pad,
        y: ctx.frame.y - headerExtra,
        width: ctx.frame.width + pad * 2,
        height: ctx.frame.height + headerExtra + pad,
      },
      chrome,
      title,
      accent,
      surface,
      showShadow,
      settleScale: 0.96 + 0.04 * settleT,
      alpha: settleT,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    const { x, y, width, height } = d.stageRect;
    const cx = x + width / 2;
    const cy = y + height / 2;

    ctx.save();
    ctx.globalAlpha *= d.alpha;
    ctx.translate(cx, cy);
    ctx.scale(d.settleScale, d.settleScale);
    ctx.translate(-cx, -cy);

    if (d.showShadow) {
      ctx.shadowColor = hexWithAlpha(d.accent, 0.25);
      ctx.shadowBlur = 42;
      ctx.shadowOffsetY = 16;
    }

    const radius = d.chrome === 'phone' ? 32 : 16;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fillStyle = d.surface;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = hexWithAlpha(d.accent, 0.45);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (d.chrome === 'browser' || d.chrome === 'window') {
      // Traffic dots
      const dotColors = ['#ef4444', '#f59e0b', '#10b981'];
      dotColors.forEach((color, idx) => {
        ctx.beginPath();
        ctx.arc(x + 20 + idx * 16, y + 18, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      });

      if (d.chrome === 'browser' && d.title) {
        const pillW = Math.min(280, width * 0.4);
        const pillX = x + (width - pillW) / 2;
        ctx.beginPath();
        ctx.roundRect(pillX, y + 8, pillW, 20, 6);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.fill();
        ctx.font = '500 11px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(d.title, x + width / 2, y + 18, pillW - 16);
      }
    } else if (d.chrome === 'phone') {
      // Dynamic island notch
      ctx.beginPath();
      ctx.roundRect(cx - 44, y + 8, 88, 12, 6);
      ctx.fillStyle = '#020617';
      ctx.fill();
    }

    ctx.restore();
  },
};

// ── 10. Safe-Area Overlay ────────────────────────────────────────────────────

export interface SafeAreaLayout {
  canvasWidth: number;
  canvasHeight: number;
  cropRect: NativeRect;
  aspect: '9:16' | '1:1' | '4:5';
  opacity: number;
  accent: string;
  showLabels: boolean;
}

export const safeAreaHandler: NativePrimitiveHandler<SafeAreaLayout> = {
  entry: 'native/safe-area',
  layer: 'foreground',
  space: 'screen',
  layout(ctx) {
    const aspectRaw = varString(ctx.vars, 'aspect', '9:16');
    const aspect =
      aspectRaw === '1:1' || aspectRaw === '4:5' ? aspectRaw : '9:16';
    const opacity = clamp01(varPercent(ctx.vars, 'opacity', 0.45));
    const accent = varString(ctx.vars, 'accent', '#22d3ee');
    const showLabels = varBoolean(ctx.vars, 'showLabels', true);

    const targetRatio = aspect === '9:16' ? 9 / 16 : aspect === '4:5' ? 4 / 5 : 1;
    const canvasRatio = ctx.canvasWidth / Math.max(1, ctx.canvasHeight);

    let cropW = ctx.canvasWidth;
    let cropH = ctx.canvasHeight;
    if (canvasRatio > targetRatio) {
      cropH = ctx.canvasHeight;
      cropW = cropH * targetRatio;
    } else {
      cropW = ctx.canvasWidth;
      cropH = cropW / targetRatio;
    }
    const cropX = (ctx.canvasWidth - cropW) / 2;
    const cropY = (ctx.canvasHeight - cropH) / 2;

    return {
      canvasWidth: ctx.canvasWidth,
      canvasHeight: ctx.canvasHeight,
      cropRect: { x: cropX, y: cropY, width: cropW, height: cropH },
      aspect,
      opacity,
      accent,
      showLabels,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();

    // Dim outside crop zone
    ctx.beginPath();
    ctx.rect(0, 0, d.canvasWidth, d.canvasHeight);
    ctx.rect(d.cropRect.x, d.cropRect.y, d.cropRect.width, d.cropRect.height);
    ctx.fillStyle = `rgba(2, 6, 23, ${(d.opacity * 0.65).toFixed(3)})`;
    ctx.fill('evenodd');

    // Dashed border
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = hexWithAlpha(d.accent, Math.max(0.35, d.opacity));
    ctx.lineWidth = 2;
    ctx.strokeRect(
      d.cropRect.x,
      d.cropRect.y,
      d.cropRect.width,
      d.cropRect.height,
    );

    if (d.showLabels) {
      ctx.setLineDash([]);
      const label = `Safe area · ${d.aspect}`;
      ctx.font = '600 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = d.accent;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(label, d.cropRect.x + 10, d.cropRect.y + 10);
    }

    ctx.restore();
  },
};
