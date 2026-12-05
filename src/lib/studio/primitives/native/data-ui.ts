/**
 * lib/studio/primitives/native/data-ui.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Data & HUD native primitives:
 *   - `native/count-up`
 *   - `native/chart-story`
 *   - `native/step-counter`
 *   - `native/progress-rail`
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { NativePoint, NativePrimitiveHandler, NativeRect } from './types';
import {
  clamp01,
  easeOutBack,
  easeOutCubic,
  hexWithAlpha,
  varBoolean,
  varList,
  varNumber,
  varPercent,
  varString,
} from './types';

// ── 5. Count-Up / Stat ───────────────────────────────────────────────────────

export interface CountUpLayout {
  center: NativePoint;
  formattedValue: string;
  label: string;
  accent: string;
  textColor: string;
  fontSize: number;
  scale: number;
  alpha: number;
}

export const countUpHandler: NativePrimitiveHandler<CountUpLayout> = {
  entry: 'native/count-up',
  layer: 'overlay',
  space: 'content',
  layout(ctx) {
    const start = varNumber(ctx.vars, 'start', 0);
    const end = varNumber(ctx.vars, 'end', 100);
    const decimals = Math.max(0, Math.min(4, Math.round(varNumber(ctx.vars, 'decimals', 0))));
    const prefix = varString(ctx.vars, 'prefix', '');
    const suffix = varString(ctx.vars, 'suffix', '%');
    const label = varString(ctx.vars, 'label', 'Faster workflow');
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const textColor = varString(ctx.vars, 'textColor', '#ffffff');
    const nx = varPercent(ctx.vars, 'x', 0.5);
    const ny = varPercent(ctx.vars, 'y', 0.5);
    const fontSize = Math.max(24, Math.round(varNumber(ctx.vars, 'fontSize', 84)));

    const center = ctx.contentPoint(nx, ny);
    const countT = easeOutCubic(clamp01(ctx.progress / 0.72));
    const current = start + (end - start) * countT;
    const formattedNumber =
      decimals > 0
        ? current.toFixed(decimals)
        : Math.round(current).toLocaleString('en-US');

    // Gentle pulse right as the number lands
    const settleT = clamp01((ctx.progress - 0.72) / 0.16);
    const pulse =
      ctx.progress >= 0.72 && ctx.progress <= 0.88
        ? 1 + 0.05 * Math.sin(settleT * Math.PI)
        : 1;
    const enterAlpha = easeOutCubic(clamp01(ctx.progress / 0.12));

    return {
      center,
      formattedValue: `${prefix}${formattedNumber}${suffix}`,
      label,
      accent,
      textColor,
      fontSize,
      scale: pulse,
      alpha: enterAlpha,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    ctx.globalAlpha *= d.alpha;
    ctx.translate(d.center.x, d.center.y);
    ctx.scale(d.scale, d.scale);

    // Subtle card pill behind stat
    const padX = 32;
    const cardH = d.fontSize + (d.label ? 54 : 28);
    ctx.font = `800 ${d.fontSize}px Inter, system-ui, sans-serif`;
    const numW = ctx.measureText?.(d.formattedValue)?.width ?? d.formattedValue.length * d.fontSize * 0.6;
    const cardW = Math.max(220, numW + padX * 2);

    ctx.beginPath();
    ctx.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 18);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.strokeStyle = hexWithAlpha(d.accent, 0.65);
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = d.textColor;
    ctx.fillText(d.formattedValue, 0, d.label ? -12 : 0);

    if (d.label) {
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.fillStyle = d.accent;
      ctx.fillText(d.label, 0, d.fontSize * 0.45);
    }

    ctx.restore();
  },
};

// ── 6. Chart Story ───────────────────────────────────────────────────────────

export interface ChartBarDatum {
  label: string;
  value: number;
  ratio: number;
  emphasized: boolean;
}

export interface ChartStoryLayout {
  cardRect: NativeRect;
  title: string;
  unit: string;
  chartType: 'bar' | 'progress' | 'donut';
  accent: string;
  items: ChartBarDatum[];
  revealProgress: number;
  alpha: number;
}

export const chartStoryHandler: NativePrimitiveHandler<ChartStoryLayout> = {
  entry: 'native/chart-story',
  layer: 'overlay',
  space: 'content',
  layout(ctx) {
    const title = varString(ctx.vars, 'title', 'Latency reduction');
    const unit = varString(ctx.vars, 'unit', 'ms');
    const typeRaw = varString(ctx.vars, 'chartType', 'bar');
    const chartType =
      typeRaw === 'progress' || typeRaw === 'donut' ? typeRaw : 'bar';
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const labels = varList(ctx.vars, 'labels', ['Legacy', 'v2', 'Qeda']);
    const rawValues = varList(ctx.vars, 'values', ['420', '210', '68']);
    const emphasizeIndex = Math.max(
      0,
      Math.round(varNumber(ctx.vars, 'emphasizeIndex', 2)),
    );
    const nx = varPercent(ctx.vars, 'x', 0.5);
    const ny = varPercent(ctx.vars, 'y', 0.5);

    const parsed = labels.map((label, index) => {
      const n = Number.parseFloat(rawValues[index] ?? '0');
      return {
        label,
        value: Number.isFinite(n) ? Math.max(0, n) : 0,
        emphasized: index === emphasizeIndex,
      };
    });
    const maxValue = Math.max(1, ...parsed.map((item) => item.value));
    const revealProgress = easeOutCubic(clamp01(ctx.progress / 0.65));
    const alpha = easeOutCubic(clamp01(ctx.progress / 0.12));

    const center = ctx.contentPoint(nx, ny);
    const cardW = Math.min(ctx.frame.contentWidth * 0.72, 460);
    const cardH = Math.min(ctx.frame.contentHeight * 0.65, 290);

    return {
      cardRect: {
        x: center.x - cardW / 2,
        y: center.y - cardH / 2,
        width: cardW,
        height: cardH,
      },
      title,
      unit,
      chartType,
      accent,
      items: parsed.map((item) => ({
        ...item,
        ratio: (item.value / maxValue) * revealProgress,
      })),
      revealProgress,
      alpha,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    const { x, y, width, height } = d.cardRect;
    ctx.save();
    ctx.globalAlpha *= d.alpha;

    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 16);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.strokeStyle = hexWithAlpha(d.accent, 0.45);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(d.title, x + 22, y + 18, width - 44);

    if (d.items.length === 0) {
      ctx.restore();
      return;
    }

    if (d.chartType === 'donut') {
      const total = Math.max(
        1,
        d.items.reduce((sum, item) => sum + item.value, 0),
      );
      const cx = x + width * 0.34;
      const cy = y + height * 0.56;
      const radius = Math.min(width, height) * 0.25;
      let startAngle = -Math.PI / 2;
      d.items.forEach((item, index) => {
        const sweep = (item.value / total) * Math.PI * 2 * d.revealProgress;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, startAngle, startAngle + sweep);
        ctx.lineWidth = 22;
        ctx.strokeStyle = item.emphasized
          ? d.accent
          : `rgba(148, 163, 184, ${(0.35 + index * 0.15).toFixed(2)})`;
        ctx.stroke();
        startAngle += sweep;

        const ly = y + 66 + index * 28;
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        ctx.fillStyle = item.emphasized ? '#ffffff' : '#cbd5e1';
        ctx.fillText(`${item.label}: ${item.value}${d.unit}`, x + width * 0.58, ly);
      });
      ctx.restore();
      return;
    }

    if (d.chartType === 'progress') {
      const barX = x + 22;
      const barMaxW = width - 44;
      const rowStartY = y + 60;
      const rowH = Math.min(46, (height - 76) / d.items.length);
      d.items.forEach((item, index) => {
        const ry = rowStartY + index * rowH;
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        ctx.fillStyle = item.emphasized ? '#ffffff' : '#cbd5e1';
        ctx.textAlign = 'left';
        ctx.fillText(item.label, barX, ry);
        ctx.textAlign = 'right';
        ctx.fillText(`${item.value}${d.unit}`, barX + barMaxW, ry);

        ctx.beginPath();
        ctx.roundRect(barX, ry + 20, barMaxW, 10, 5);
        ctx.fillStyle = 'rgba(51, 65, 85, 0.8)';
        ctx.fill();

        const fillW = Math.max(8, barMaxW * item.ratio);
        ctx.beginPath();
        ctx.roundRect(barX, ry + 20, fillW, 10, 5);
        ctx.fillStyle = item.emphasized ? d.accent : '#64748b';
        ctx.fill();
      });
      ctx.restore();
      return;
    }

    // Default: vertical bar chart
    const areaX = x + 28;
    const areaY = y + 62;
    const areaW = width - 56;
    const areaH = height - 104;
    const slotW = areaW / d.items.length;
    const barW = Math.min(64, slotW * 0.56);

    d.items.forEach((item, index) => {
      const bx = areaX + slotW * index + (slotW - barW) / 2;
      const bh = Math.max(4, areaH * item.ratio);
      const by = areaY + areaH - bh;

      ctx.beginPath();
      ctx.roundRect(bx, by, barW, bh, 8);
      ctx.fillStyle = item.emphasized ? d.accent : '#475569';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.font = '700 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = item.emphasized ? '#ffffff' : '#cbd5e1';
      ctx.fillText(`${item.value}${d.unit}`, bx + barW / 2, by - 4);

      ctx.textBaseline = 'top';
      ctx.font = '500 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(item.label, bx + barW / 2, areaY + areaH + 8);
    });

    ctx.restore();
  },
};

// ── 7. Step Counter (Native) ─────────────────────────────────────────────────

export interface NativeStepRow {
  index: number;
  text: string;
  active: boolean;
  alpha: number;
  offsetX: number;
}

export interface StepCounterLayout {
  origin: NativePoint;
  accent: string;
  rows: NativeStepRow[];
}

export const stepCounterNativeHandler: NativePrimitiveHandler<StepCounterLayout> = {
  entry: 'native/step-counter',
  layer: 'overlay',
  space: 'content',
  layout(ctx) {
    const steps = varList(ctx.vars, 'steps', [
      'Connect your account',
      'Import a project',
      'Share the result',
    ]);
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const nx = varPercent(ctx.vars, 'x', 0.08);
    const ny = varPercent(ctx.vars, 'y', 0.22);
    const activeStep = Math.round(varNumber(ctx.vars, 'activeStep', 0));
    const origin = ctx.contentPoint(nx, ny);

    const stepSpan = 1 / Math.max(1, steps.length * 1.4);
    const rows: NativeStepRow[] = steps.map((text, index) => {
      const start = index * stepSpan;
      const t = easeOutBack(clamp01((ctx.progress - start) / 0.16));
      const active =
        activeStep > 0
          ? index + 1 === activeStep
          : Math.min(steps.length - 1, Math.floor(ctx.progress * steps.length)) ===
            index;
      return {
        index: index + 1,
        text,
        active,
        alpha: clamp01(t),
        offsetX: (1 - t) * -18,
      };
    });

    return { origin, accent, rows };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    d.rows.forEach((row, i) => {
      if (row.alpha <= 0.01) return;
      const rx = d.origin.x + row.offsetX;
      const ry = d.origin.y + i * 44;

      ctx.save();
      ctx.globalAlpha *= row.alpha;

      // Badge pill
      ctx.beginPath();
      ctx.roundRect(rx, ry, 28, 28, 14);
      ctx.fillStyle = row.active ? d.accent : 'rgba(30, 41, 59, 0.9)';
      ctx.fill();
      ctx.strokeStyle = row.active ? '#ffffff' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = '700 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(row.index), rx + 14, ry + 14);

      // Step text pill
      ctx.font = '600 15px Inter, system-ui, sans-serif';
      const labelW = ctx.measureText?.(row.text)?.width ?? row.text.length * 8;
      ctx.beginPath();
      ctx.roundRect(rx + 36, ry, labelW + 24, 28, 8);
      ctx.fillStyle = row.active
        ? 'rgba(15, 23, 42, 0.92)'
        : 'rgba(15, 23, 42, 0.72)';
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = row.active ? '#ffffff' : '#cbd5e1';
      ctx.fillText(row.text, rx + 48, ry + 14);
      ctx.restore();
    });
    ctx.restore();
  },
};

// ── 8. Progress Rail ─────────────────────────────────────────────────────────

export interface ProgressRailLayout {
  barRect: NativeRect;
  fillWidth: number;
  label: string;
  percentText: string;
  accent: string;
  position: 'top' | 'bottom';
  showPercent: boolean;
}

export const progressRailHandler: NativePrimitiveHandler<ProgressRailLayout> = {
  entry: 'native/progress-rail',
  layer: 'foreground',
  space: 'screen',
  layout(ctx) {
    const label = varString(ctx.vars, 'label', 'Product Walkthrough');
    const accent = varString(ctx.vars, 'accent', '#6366f1');
    const position = varString(ctx.vars, 'position', 'bottom') === 'top' ? 'top' : 'bottom';
    const showPercent = varBoolean(ctx.vars, 'showPercent', true);
    const barH = 6;
    const barY = position === 'top' ? 0 : ctx.canvasHeight - barH;

    return {
      barRect: { x: 0, y: barY, width: ctx.canvasWidth, height: barH },
      fillWidth: ctx.canvasWidth * clamp01(ctx.progress),
      label,
      percentText: `${Math.round(clamp01(ctx.progress) * 100)}%`,
      accent,
      position,
      showPercent,
    };
  },
  paint(ctx, op) {
    const d = op.layoutData;
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.fillRect(d.barRect.x, d.barRect.y, d.barRect.width, d.barRect.height);

    ctx.fillStyle = d.accent;
    ctx.fillRect(d.barRect.x, d.barRect.y, d.fillWidth, d.barRect.height);

    if (d.label || d.showPercent) {
      const badgeY =
        d.position === 'top' ? d.barRect.height + 10 : d.barRect.y - 26;
      const text = d.showPercent && d.label
        ? `${d.label} · ${d.percentText}`
        : d.label || d.percentText;
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      const w = (ctx.measureText?.(text)?.width ?? text.length * 6.5) + 18;
      ctx.beginPath();
      ctx.roundRect(16, badgeY, w, 20, 6);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(text, 25, badgeY + 10);
    }
    ctx.restore();
  },
};
