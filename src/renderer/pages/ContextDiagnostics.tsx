/**
 * renderer/pages/ContextDiagnostics.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Diagnostics page for token/context management. Shows:
 *   - Current context window fill percentage and status
 *   - History of pruning operations
 *   - 30-day cost and token trends
 *   - Active warnings and recommendations
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { formatTokens } from '@/hooks/use-message-usage';
import type { ContextDiagnosticsData } from '@/types/token-usage';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircleIcon,
  TrendingUpIcon,
  Zap,
} from 'lucide-react';

const StatusColors = {
  safe: { bg: 'bg-green-500/10', text: 'text-green-700', border: 'border-green-200' },
  warning: { bg: 'bg-yellow-500/10', text: 'text-yellow-700', border: 'border-yellow-200' },
  critical: { bg: 'bg-red-500/10', text: 'text-red-700', border: 'border-red-200' },
};

export default function ContextDiagnostics() {
  const { sessionId } = useParams<{ sessionId?: string }>();
  const [diagnostics, setDiagnostics] = useState<ContextDiagnosticsData | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | undefined>();

  useEffect(() => {
    if (!sessionId) {
      setError(new Error('No session ID provided'));
      setLoading(false);
      return;
    }

    let cancelled = false;

    const fetchData = async () => {
      try {
        const data = await window.electron.ipc.invoke<ContextDiagnosticsData>(
          'diagnostics:context-state',
          { sessionId }
        );
        if (!cancelled) {
          setDiagnostics(data);
          setError(undefined);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err : new Error(String(err)));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchData();

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  if (loading) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Spinner className="h-6 w-6" />
          <p className="text-sm text-muted-foreground">Loading diagnostics…</p>
        </div>
      </div>
    );
  }

  if (error || !diagnostics) {
    return (
      <div className="flex h-full w-full flex-col gap-4 p-6">
        <PageHeader
          crumbs={[{ label: 'Tools' }, { label: 'Diagnostics' }]}
        />
        <Alert variant="destructive">
          <AlertCircleIcon className="h-4 w-4" />
          <AlertDescription>
            {error?.message ?? 'Failed to load diagnostics'}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const { status, fillPercentage } = diagnostics.currentSession;
  const statusColors = StatusColors[status as keyof typeof StatusColors];

  return (
    <div className="flex h-full w-full flex-col gap-4 overflow-auto p-6">
      <PageHeader
        crumbs={[{ label: 'Tools' }, { label: 'Diagnostics' }]}
      />

      {/* Current context window status */}
      <Card className={`border-2 ${statusColors.border}`}>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Context Window Status</CardTitle>
              <CardDescription>
                {diagnostics.modelSpecs.provider} / {diagnostics.modelSpecs.model}
              </CardDescription>
            </div>
            <Badge
              className={`${statusColors.bg} ${statusColors.text} border-0`}
            >
              {status === 'safe' && <CheckCircleIcon className="mr-1 h-3 w-3" />}
              {status === 'warning' && <AlertTriangleIcon className="mr-1 h-3 w-3" />}
              {status === 'critical' && <AlertCircleIcon className="mr-1 h-3 w-3" />}
              {status.toUpperCase()}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Progress bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Context Fill</span>
              <span className="text-sm font-mono">
                {fillPercentage.toFixed(1)}%
              </span>
            </div>
            <div className="h-3 w-full bg-muted rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${
                  status === 'safe'
                    ? 'bg-gradient-to-r from-green-500 to-emerald-500'
                    : status === 'warning'
                      ? 'bg-gradient-to-r from-yellow-500 to-orange-500'
                      : 'bg-gradient-to-r from-red-500 to-rose-500'
                }`}
                style={{ width: `${Math.min(fillPercentage, 100)}%` }}
              />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground">
              <div>Safe: 0–80%</div>
              <div>Warning: 80–95%</div>
              <div>Critical: 95%+</div>
            </div>
          </div>

          {/* Token metrics */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg bg-muted/50 p-2">
              <div className="text-xs font-medium text-muted-foreground">Messages</div>
              <div className="text-lg font-semibold">
                {diagnostics.currentSession.messageCount}
              </div>
            </div>
            <div className="rounded-lg bg-muted/50 p-2">
              <div className="text-xs font-medium text-muted-foreground">Tokens</div>
              <div className="text-lg font-semibold">
                {formatTokens(diagnostics.currentSession.estimatedTokens)}
              </div>
            </div>
            <div className="rounded-lg bg-muted/50 p-2">
              <div className="text-xs font-medium text-muted-foreground">Window Size</div>
              <div className="text-lg font-semibold">
                {formatTokens(diagnostics.currentSession.contextWindowSize)}
              </div>
            </div>
          </div>

          {/* Thresholds and recommendations */}
          <div className="space-y-1 rounded-lg border border-border/40 bg-muted/20 p-2 text-xs">
            <div>
              <span className="font-medium">Safe zone:</span> 0–80% fill (normal operation)
            </div>
            <div>
              <span className="font-medium">Warning zone:</span> 80–95% fill (consider
              pruning or new session)
            </div>
            <div>
              <span className="font-medium">Critical zone:</span> 95%+ fill (blocked; must
              reset context)
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Warnings */}
      {diagnostics.warnings.length > 0 && (
        <Card className="border-orange-200 bg-orange-50">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertTriangleIcon className="h-4 w-4" />
              Active Warnings
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {diagnostics.warnings.map((warning, i) => (
              <Alert
                key={i}
                variant={warning.level === 'critical' ? 'destructive' : 'default'}
              >
                <AlertCircleIcon className="h-4 w-4" />
                <AlertDescription>
                  <div className="font-medium">{warning.message}</div>
                  {warning.recommendation && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      📌 {warning.recommendation}
                    </div>
                  )}
                </AlertDescription>
              </Alert>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Pruning history */}
      {diagnostics.pruningHistory.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Zap className="h-4 w-4" />
              Pruning History
            </CardTitle>
            <CardDescription>
              Recent context compression operations
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {diagnostics.pruningHistory.map((entry, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border/40 bg-muted/20 p-2 text-xs"
                >
                  <div className="flex flex-col gap-0.5">
                    <div className="font-medium">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </div>
                    <div className="text-muted-foreground">
                      {entry.messagesBefore}→{entry.messagesAfter} messages,{' '}
                      {formatTokens(entry.tokensSaved)} tokens saved ({entry.strategy})
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Monthly trend */}
      {diagnostics.monthlyTrend.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUpIcon className="h-4 w-4" />
              30-Day Trend
            </CardTitle>
            <CardDescription>
              Daily token usage and estimated costs
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border/40">
                    <th className="px-2 py-1 text-left font-medium">Date</th>
                    <th className="px-2 py-1 text-right font-medium">Tokens</th>
                    <th className="px-2 py-1 text-right font-medium">Cost</th>
                    <th className="px-2 py-1 text-right font-medium">Messages</th>
                  </tr>
                </thead>
                <tbody>
                  {diagnostics.monthlyTrend.map((day) => (
                    <tr
                      key={day.date}
                      className="border-b border-border/40 hover:bg-muted/50"
                    >
                      <td className="px-2 py-1 font-mono text-[10px]">{day.date}</td>
                      <td className="px-2 py-1 text-right font-mono">
                        {formatTokens(day.tokens)}
                      </td>
                      <td className="px-2 py-1 text-right font-mono">
                        ${day.cost.toFixed(4)}
                      </td>
                      <td className="px-2 py-1 text-right font-mono">
                        {day.messageCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
