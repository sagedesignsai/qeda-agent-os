import { Loader2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface PreviewData {
  bounds: {
    width: number;
    depth: number;
  };
  stats: {
    roadCount: number;
    buildingFootprints: number;
    residentialCount: number;
    foliageCount: number;
  };
  datumMeters: number;
  offline?: boolean;
  message?: string;
}

interface MotionWorldbuilderPreviewPanelProps {
  loading: boolean;
  data: PreviewData | null;
  error: string | null;
  onRefresh: (force?: boolean) => void;
}

export function MotionWorldbuilderPreviewPanel({
  loading,
  data,
  error,
  onRefresh,
}: MotionWorldbuilderPreviewPanelProps) {
  return (
    <div className="flex min-h-full flex-col gap-3 rounded-lg border border-border/60 bg-card/30 p-3">
      <div>
        <h3 className="text-sm font-medium">World preview</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          A data summary for the selected area. The map stays visible while you review it.
        </p>
      </div>
      {loading ? (
        <div
          className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-border/60 bg-muted/20"
          role="status"
        >
          <Loader2Icon className="size-5 animate-spin text-primary" />
          <span className="text-xs text-muted-foreground">Preparing preview data…</span>
        </div>
      ) : data ? (
        <>
          {error && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}
          {data.offline && data.message && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700">
              <strong>⚠ Offline Mode:</strong> {data.message}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {[
              ['Roads', data.stats.roadCount],
              ['Building footprints', data.stats.buildingFootprints],
              ['Generated houses', data.stats.residentialCount],
              ['Trees', data.stats.foliageCount],
            ].map(([label, count]) => (
              <div
                key={label}
                className="rounded-md border border-border/60 bg-background/60 p-3"
              >
                <p className="text-[11px] text-muted-foreground">{label}</p>
                <p className="mt-1 text-lg font-semibold">{count}</p>
              </div>
            ))}
          </div>
          <div className="rounded-md bg-muted/40 px-3 py-2 text-xs">
            Area footprint
            <span className="float-right font-medium">
              {Math.round(data.bounds.width)} m × {Math.round(data.bounds.depth)} m
            </span>
          </div>
          <div className="rounded-md bg-muted/40 px-3 py-2 text-xs">
            Terrain datum
            <span className="float-right font-medium">{Math.round(data.datumMeters)} m</span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Preview data is ready. Generate to build this world into a new project.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-auto"
            disabled={loading}
            onClick={() => onRefresh(true)}
          >
            {error ? 'Retry preview' : 'Refresh preview'}
          </Button>
        </>
      ) : (
        <div className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-border/60 bg-muted/20">
          <span className="text-xs text-muted-foreground">No preview data</span>
        </div>
      )}
    </div>
  );
}
