import { useEffect, useRef } from 'react';
import {
  drawGenerativeBackground,
  type GenerativeBackgroundStyle,
  type GenerativeBackgroundConfig,
} from '@/lib/studio/render/background-generator';

const STYLE_LABELS: Record<GenerativeBackgroundStyle, string> = {
  aurora: 'Aurora mesh',
  bauhaus: 'Bauhaus tiles',
  contours: 'Topographic contours',
  moire: 'Moire loom',
  orbits: 'Orbital rings',
  plasma: 'Plasma shader',
  prism: 'Prismatic cells',
  terrain: 'Dot terrain',
  trails: 'Silk trails',
  waves: 'Color waves',
};

export interface BackgroundPreviewStageProps {
  open: boolean;
  mode: 'generative' | 'classic';
  genConfig: GenerativeBackgroundConfig;
  classicCss: string;
}

export function BackgroundPreviewStage({
  open,
  mode,
  genConfig,
  classicCss,
}: BackgroundPreviewStageProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open || mode !== 'generative') return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();

    const paint = (now: number) => {
      drawGenerativeBackground(ctx, {
        width: canvas.width,
        height: canvas.height,
        config: genConfig,
        timeMs: genConfig.animated ? now - start : 0,
      });
      if (genConfig.animated) {
        rafId = requestAnimationFrame(paint);
      }
    };

    paint(start);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [open, mode, genConfig]);

  return (
    <div className="relative flex h-[clamp(15rem,42vh,31rem)] w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border/50 bg-black/40 shadow-inner">
      {mode === 'generative' ? (
        <canvas
          ref={previewCanvasRef}
          width={640}
          height={360}
          aria-label="Canvas background preview"
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <div
          className="absolute inset-0"
          style={{ background: classicCss }}
          aria-label="Canvas background preview"
        />
      )}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 sm:p-4">
        <div className="rounded-md border border-white/15 bg-black/35 px-2.5 py-1.5 text-[11px] font-medium text-white/90 shadow-sm backdrop-blur-sm">
          {mode === 'generative'
            ? STYLE_LABELS[genConfig.style]
            : 'Still background'}
        </div>
        {mode === 'generative' && (
          <div className="flex items-center gap-1.5 rounded-md border border-white/15 bg-black/35 px-2.5 py-1.5 text-[10px] font-medium text-white/80 shadow-sm backdrop-blur-sm">
            <span
              className={`size-1.5 rounded-full ${
                genConfig.animated ? 'animate-pulse bg-sky-300' : 'bg-white/45'
              }`}
            />
            {genConfig.animated ? 'Motion on' : 'Still frame'}
          </div>
        )}
      </div>
    </div>
  );
}
