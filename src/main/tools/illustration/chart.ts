/**
 * main/tools/illustration/chart.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Deterministic SVG chart renderer for the `illustrate` tool.
 *
 * Models are good at choosing a chart and bad at arithmetic. Asking one to
 * hand-write bar heights usually produces bars that do not match their labels,
 * so the tool offers a structured `chart` mode: the model supplies labels and
 * series, and this module owns the scales, axes, geometry and legend.
 *
 * Supported shapes are deliberately few — bar (grouped or stacked), line,
 * area, and pie. Those cover nearly every "show this data" request, and every
 * one is pure geometry that `sharp` can rasterize without a browser.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type ChartType = 'bar' | 'line' | 'area' | 'pie';

export interface ChartSeries {
  name: string;
  values: number[];
  /** Optional hex colour; otherwise the palette is used. */
  color?: string;
}

export interface ChartSpec {
  type: ChartType;
  title?: string;
  labels: string[];
  series: ChartSeries[];
  xLabel?: string;
  yLabel?: string;
  /** Stack bars instead of grouping them. Ignored for line/area/pie. */
  stacked?: boolean;
}

export interface ChartRenderOptions {
  width: number;
  height: number;
  theme?: 'light' | 'dark';
}

const PALETTE = [
  '#6366f1',
  '#22c55e',
  '#f59e0b',
  '#ef4444',
  '#06b6d4',
  '#a855f7',
  '#84cc16',
  '#f97316',
  '#ec4899',
  '#14b8a6',
];

interface ChartPalette {
  background: string;
  card: string;
  border: string;
  text: string;
  muted: string;
  grid: string;
  axis: string;
}

const THEMES: Record<'light' | 'dark', ChartPalette> = {
  light: {
    background: '#ffffff',
    card: '#ffffff',
    border: '#e2e8f0',
    text: '#0f172a',
    muted: '#64748b',
    grid: '#e2e8f0',
    axis: '#cbd5e1',
  },
  dark: {
    background: '#0b1120',
    card: '#111827',
    border: '#1f2937',
    text: '#e5e7eb',
    muted: '#94a3b8',
    grid: '#1f2937',
    axis: '#334155',
  },
};

const FONT =
  "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function text(value: string, max = 18): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

function fmt(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(1);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function assertSpec(spec: ChartSpec): void {
  if (!Array.isArray(spec.labels) || spec.labels.length === 0) {
    throw new Error('chart.labels must contain at least one label.');
  }
  if (!Array.isArray(spec.series) || spec.series.length === 0) {
    throw new Error('chart.series must contain at least one series.');
  }
  for (const series of spec.series) {
    if (series.values.length !== spec.labels.length) {
      throw new Error(
        `Series "${series.name}" has ${series.values.length} values but there are ${spec.labels.length} labels. Every series needs one value per label.`,
      );
    }
    if (series.values.some((value) => !Number.isFinite(value) || value < 0)) {
      throw new Error(
        `Series "${series.name}" contains a negative or non-finite value. Charts in illustrate accept non-negative numbers only.`,
      );
    }
  }
  if (spec.type === 'pie' && spec.series.length !== 1) {
    throw new Error('A pie chart needs exactly one series.');
  }
}

function seriesColors(spec: ChartSpec): string[] {
  return spec.series.map(
    (series, index) => series.color ?? PALETTE[index % PALETTE.length],
  );
}

function legendItems(spec: ChartSpec): Array<{ label: string; color: string }> {
  if (spec.type === 'pie') {
    return spec.labels.map((label, index) => ({
      label,
      color: PALETTE[index % PALETTE.length],
    }));
  }
  const colors = seriesColors(spec);
  return spec.series.map((series, index) => ({
    label: series.name,
    color: colors[index],
  }));
}

function renderLegend(
  items: Array<{ label: string; color: string }>,
  x: number,
  y: number,
  width: number,
  colors: ChartPalette,
): string {
  const parts: string[] = [];
  let cursor = x;
  for (const item of items) {
    const label = text(item.label, 22);
    const itemWidth = 12 + label.length * 6.6 + 18;
    if (cursor + itemWidth > x + width) break;
    parts.push(
      `<rect x="${cursor}" y="${y - 8}" width="10" height="10" rx="2" fill="${item.color}"/>`,
      `<text x="${cursor + 15}" y="${y}" font-family="${FONT}" font-size="11" fill="${colors.muted}">${escapeXml(label)}</text>`,
    );
    cursor += itemWidth;
  }
  return parts.join('');
}

function renderAxes(
  spec: ChartSpec,
  plot: { left: number; top: number; width: number; height: number },
  max: number,
  colors: ChartPalette,
): string {
  const parts: string[] = [];
  const ticks = 4;
  for (let i = 0; i <= ticks; i += 1) {
    const value = (max * i) / ticks;
    const y = plot.top + plot.height - (i / ticks) * plot.height;
    parts.push(
      `<line x1="${plot.left}" y1="${y}" x2="${plot.left + plot.width}" y2="${y}" stroke="${colors.grid}" stroke-width="1"/>`,
      `<text x="${plot.left - 10}" y="${y + 4}" text-anchor="end" font-family="${FONT}" font-size="10" fill="${colors.muted}">${fmt(value)}</text>`,
    );
  }
  parts.push(
    `<line x1="${plot.left}" y1="${plot.top}" x2="${plot.left}" y2="${plot.top + plot.height}" stroke="${colors.axis}" stroke-width="1"/>`,
    `<line x1="${plot.left}" y1="${plot.top + plot.height}" x2="${plot.left + plot.width}" y2="${plot.top + plot.height}" stroke="${colors.axis}" stroke-width="1"/>`,
  );

  if (spec.yLabel) {
    parts.push(
      `<text transform="translate(16 ${plot.top + plot.height / 2}) rotate(-90)" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${colors.muted}">${escapeXml(text(spec.yLabel, 28))}</text>`,
    );
  }
  if (spec.xLabel) {
    parts.push(
      `<text x="${plot.left + plot.width / 2}" y="${plot.top + plot.height + 46}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${colors.muted}">${escapeXml(text(spec.xLabel, 40))}</text>`,
    );
  }
  return parts.join('');
}

function renderBarChart(
  spec: ChartSpec,
  plot: { left: number; top: number; width: number; height: number },
  max: number,
  colors: string[],
  palette: ChartPalette,
): string {
  const parts: string[] = [];
  const count = spec.labels.length;
  const groupWidth = plot.width / count;
  const bandWidth = groupWidth * 0.7;
  const baseline = plot.top + plot.height;

  for (let i = 0; i < count; i += 1) {
    const groupX = plot.left + i * groupWidth;
    const bandX = groupX + (groupWidth - bandWidth) / 2;

    parts.push(
      `<text x="${plot.left + (i + 0.5) * groupWidth}" y="${baseline + 18}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${palette.muted}">${escapeXml(text(spec.labels[i], 14))}</text>`,
    );

    if (spec.stacked) {
      let stackedValue = 0;
      const barWidth = bandWidth;
      spec.series.forEach((series, seriesIndex) => {
        const value = series.values[i];
        const y = baseline - ((stackedValue + value) / max) * plot.height;
        const height = (value / max) * plot.height;
        stackedValue += value;
        if (height > 0) {
          parts.push(
            `<rect x="${bandX}" y="${y}" width="${barWidth}" height="${height}" rx="2" fill="${colors[seriesIndex]}"/>`,
          );
        }
      });
    } else {
      const barWidth = bandWidth / spec.series.length;
      spec.series.forEach((series, seriesIndex) => {
        const value = series.values[i];
        const height = (value / max) * plot.height;
        const x = bandX + seriesIndex * barWidth;
        if (height > 0) {
          parts.push(
            `<rect x="${x}" y="${baseline - height}" width="${Math.max(1, barWidth - 2)}" height="${height}" rx="2" fill="${colors[seriesIndex]}"/>`,
          );
        }
      });
    }
  }

  return parts.join('');
}

function linePoints(
  spec: ChartSpec,
  plot: { left: number; top: number; width: number; height: number },
  max: number,
  seriesIndex: number,
): Array<{ x: number; y: number }> {
  const groupWidth = plot.width / spec.labels.length;
  const values = spec.series[seriesIndex].values;
  return values.map((value, index) => ({
    x: plot.left + (index + 0.5) * groupWidth,
    y: plot.top + plot.height - (value / max) * plot.height,
  }));
}

function renderLineChart(
  spec: ChartSpec,
  plot: { left: number; top: number; width: number; height: number },
  max: number,
  colors: string[],
  palette: ChartPalette,
  filled: boolean,
): string {
  const parts: string[] = [];
  const groupWidth = plot.width / spec.labels.length;
  const baseline = plot.top + plot.height;

  spec.labels.forEach((label, index) => {
    parts.push(
      `<text x="${plot.left + (index + 0.5) * groupWidth}" y="${baseline + 18}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${palette.muted}">${escapeXml(text(label, 14))}</text>`,
    );
  });

  spec.series.forEach((series, seriesIndex) => {
    const points = linePoints(spec, plot, max, seriesIndex);
    const coords = points.map((point) => `${point.x},${point.y}`).join(' ');

    if (filled) {
      const area = `M ${points[0].x} ${baseline} L ${points
        .map((point) => `${point.x} ${point.y}`)
        .join(' L ')} L ${points[points.length - 1].x} ${baseline} Z`;
      parts.push(
        `<path d="${area}" fill="${colors[seriesIndex]}" fill-opacity="0.14"/>`,
      );
    }

    parts.push(
      `<polyline points="${coords}" fill="none" stroke="${colors[seriesIndex]}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    for (const point of points) {
      parts.push(
        `<circle cx="${point.x}" cy="${point.y}" r="3" fill="${palette.card}" stroke="${colors[seriesIndex]}" stroke-width="2"/>`,
      );
    }
  });

  return parts.join('');
}

function polarPoint(cx: number, cy: number, radius: number, angle: number) {
  return {
    x: cx + radius * Math.cos(angle),
    y: cy + radius * Math.sin(angle),
  };
}

function renderPieChart(
  spec: ChartSpec,
  plot: { left: number; top: number; width: number; height: number },
  palette: ChartPalette,
): string {
  const parts: string[] = [];
  const values = spec.series[0].values;
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0)
    throw new Error('A pie chart needs values greater than zero.');

  const cx = plot.left + plot.width / 2;
  const cy = plot.top + plot.height / 2;
  const radius = Math.max(10, Math.min(plot.width, plot.height) / 2 - 18);

  let angle = -Math.PI / 2;
  values.forEach((value, index) => {
    if (value <= 0) return;
    const slice = (value / total) * Math.PI * 2;
    const end = angle + slice;
    const color = PALETTE[index % PALETTE.length];

    if (slice >= Math.PI * 2 - 0.0001) {
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${color}"/>`,
      );
    } else {
      const startPoint = polarPoint(cx, cy, radius, angle);
      const endPoint = polarPoint(cx, cy, radius, end);
      const largeArc = slice > Math.PI ? 1 : 0;
      parts.push(
        `<path d="M ${cx} ${cy} L ${startPoint.x} ${startPoint.y} A ${radius} ${radius} 0 ${largeArc} 1 ${endPoint.x} ${endPoint.y} Z" fill="${color}"/>`,
      );
    }

    // Percentage label at the slice centroid, only when it has room.
    const percent = Math.round((value / total) * 100);
    if (percent >= 5) {
      const mid = angle + slice / 2;
      const labelPoint = polarPoint(cx, cy, radius * 0.62, mid);
      parts.push(
        `<text x="${labelPoint.x}" y="${labelPoint.y + 4}" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="600" fill="#ffffff">${percent}%</text>`,
      );
    }

    angle = end;
  });

  parts.push(
    `<circle cx="${cx}" cy="${cy}" r="${radius * 0.42}" fill="${palette.card}"/>`,
    `<text x="${cx}" y="${cy - 2}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${palette.muted}">Total</text>`,
    `<text x="${cx}" y="${cy + 16}" text-anchor="middle" font-family="${FONT}" font-size="16" font-weight="700" fill="${palette.text}">${fmt(total)}</text>`,
  );

  return parts.join('');
}

/**
 * Render a chart spec to one self-contained SVG document.
 *
 * Throws an `Error` with an actionable message when the spec is inconsistent;
 * the `illustrate` tool turns that into a tool error for the model.
 */
export function renderChartSvg(
  spec: ChartSpec,
  options: ChartRenderOptions,
): string {
  assertSpec(spec);

  const width = clamp(Math.round(options.width), 320, 4096);
  const height = clamp(Math.round(options.height), 240, 4096);
  const palette = THEMES[options.theme ?? 'light'];

  const hasTitle = Boolean(spec.title?.trim());
  const legend = legendItems(spec);
  const showLegend = legend.length > 1;
  const titleY = 30;
  const legendY = hasTitle ? 54 : 24;
  const plotTop = (showLegend ? legendY + 16 : hasTitle ? 48 : 20) + 10;

  const left = 64;
  const right = 32;
  const bottom = 56;
  const plot = {
    left,
    top: plotTop,
    width: Math.max(40, width - left - right),
    height: Math.max(40, height - plotTop - bottom),
  };

  const maxima = spec.labels.map((_, labelIndex) => {
    if (spec.stacked) {
      return spec.series.reduce(
        (sum, series) => sum + series.values[labelIndex],
        0,
      );
    }
    return Math.max(...spec.series.map((series) => series.values[labelIndex]));
  });
  const rawMax = Math.max(...maxima, 1);
  const max = rawMax * 1.08;
  const colors = seriesColors(spec);

  const body =
    spec.type === 'pie'
      ? renderPieChart(spec, plot, palette)
      : [
          renderAxes(spec, plot, max, palette),
          spec.type === 'bar'
            ? renderBarChart(spec, plot, max, colors, palette)
            : renderLineChart(
                spec,
                plot,
                max,
                colors,
                palette,
                spec.type === 'area',
              ),
        ].join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(spec.title ?? 'Chart')}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${palette.background}"/>`,
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${palette.card}" stroke="${palette.border}"/>`,
    hasTitle
      ? `<text x="${left}" y="${titleY}" font-family="${FONT}" font-size="16" font-weight="700" fill="${palette.text}">${escapeXml(text(spec.title ?? '', 72))}</text>`
      : '',
    showLegend ? renderLegend(legend, left, legendY, plot.width, palette) : '',
    body,
    '</svg>',
  ].join('');
}
