/**
 * renderer/pages/AIUsageDashboard.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Cost transparency and usage analytics dashboard. Shows:
 *   - Current session spend and token count
 *   - Spend aggregation by provider/model
 *   - Monthly trends and cost per turn
 *   - Free-tier quota information
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useState, useMemo } from 'react';
import { useParams } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { formatTokens } from '@/hooks/use-message-usage';
import type { UsageDashboardData } from '@/types/token-usage';
import { AlertCircleIcon, TrendingUpIcon, Zap } from 'lucide-react';

export default function AIUsageDashboard() {
  const { sessionId } = useParams<{ sessionId?: string }>();
  const [dashboardData, setDashboardData] = useState<UsageDashboardData | undefined>();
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
        const data = await window.electron.ipc.invoke<UsageDashboardData>(
          'usage:dashboard-data',
          { sessionId }
        );
        if (!cancelled) {
          setDashboardData(data);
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
          <p className="text-sm text-muted-foreground">Loading usage data…</p>
        </div>
      </div>
    );
  }

  if (error || !dashboardData) {
    return (
      <div className="flex h-full w-full flex-col gap-4 p-6">
        <PageHeader
          crumbs={[{ label: 'Tools' }, { label: 'AI & Usage' }]}
        />
        <Alert variant="destructive">
          <AlertCircleIcon className="h-4 w-4" />
          <AlertDescription>
            {error?.message ?? 'Failed to load usage data'}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col gap-4 overflow-auto p-6">
      <PageHeader
        crumbs={[{ label: 'Tools' }, { label: 'AI & Usage' }]}
      />

      {/* Top-level metrics grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        {/* Current session */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Current Session
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              <div className="text-2xl font-bold">
                ${dashboardData.currentSession.totalCost.toFixed(4)}
              </div>
              <p className="text-xs text-muted-foreground">
                {formatTokens(dashboardData.currentSession.totalTokens)} tokens
              </p>
              <p className="text-xs text-muted-foreground">
                {dashboardData.currentSession.turnCount} turns
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Today */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Today
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              <div className="text-2xl font-bold">
                ${dashboardData.today.totalCost.toFixed(4)}
              </div>
              <p className="text-xs text-muted-foreground">
                {formatTokens(dashboardData.today.totalTokens)} tokens
              </p>
              <p className="text-xs text-muted-foreground">
                {dashboardData.today.turnCount} turns
              </p>
            </div>
          </CardContent>
        </Card>

        {/* This week */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              This Week
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              <div className="text-2xl font-bold">
                ${dashboardData.week.totalCost.toFixed(4)}
              </div>
              <p className="text-xs text-muted-foreground">
                {formatTokens(dashboardData.week.totalTokens)} tokens
              </p>
              <p className="text-xs text-muted-foreground">
                {dashboardData.week.turnCount} turns
              </p>
            </div>
          </CardContent>
        </Card>

        {/* This month */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              This Month
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              <div className="text-2xl font-bold">
                ${dashboardData.month.totalCost.toFixed(4)}
              </div>
              <p className="text-xs text-muted-foreground">
                {formatTokens(dashboardData.month.totalTokens)} tokens
              </p>
              <p className="text-xs text-muted-foreground">
                {dashboardData.month.turnCount} turns
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Spend by provider breakdown */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Zap className="h-4 w-4" />
            Spend by Provider
          </CardTitle>
          <CardDescription>
            Token usage and cost breakdown across all providers
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {dashboardData.byProvider.length === 0 ? (
              <p className="text-sm text-muted-foreground">No usage data yet</p>
            ) : (
              dashboardData.byProvider.map((item) => (
                <div
                  key={`${item.provider}-${item.model}`}
                  className="flex items-center justify-between gap-4 rounded-lg border border-border/40 bg-muted/20 p-3"
                >
                  <div className="flex flex-col gap-0.5">
                    <div className="text-sm font-medium">
                      {item.provider} / {item.model}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatTokens(item.tokens)} tokens, {item.turnsCount} turns
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-16 bg-muted rounded-full h-2 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-blue-500 to-cyan-500"
                        style={{ width: `${item.percentage}%` }}
                      />
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold">
                        ${item.cost.toFixed(4)}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {item.percentage.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      {/* Free-tier quota info if available */}
      {dashboardData.quotaInfo && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Free Tier Quota</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">
                  {dashboardData.quotaInfo.provider}
                </span>
                <Badge variant="outline">
                  {dashboardData.quotaInfo.remaining} / {dashboardData.quotaInfo.limit}
                </Badge>
              </div>
              <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-green-500 to-emerald-500"
                  style={{
                    width: `${(dashboardData.quotaInfo.remaining / dashboardData.quotaInfo.limit) * 100}%`,
                  }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {(
                  (dashboardData.quotaInfo.remaining / dashboardData.quotaInfo.limit) *
                  100
                ).toFixed(1)}% remaining
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Model specs reference */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Model Specifications</CardTitle>
          <CardDescription>Pricing and context window reference</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border/40">
                  <th className="px-2 py-1 text-left font-medium">Provider / Model</th>
                  <th className="px-2 py-1 text-right font-medium">Context</th>
                  <th className="px-2 py-1 text-right font-medium">Input</th>
                  <th className="px-2 py-1 text-right font-medium">Output</th>
                </tr>
              </thead>
              <tbody>
                {dashboardData.pricingReference.map((spec) => (
                  <tr
                    key={`${spec.provider}-${spec.model}`}
                    className="border-b border-border/40 hover:bg-muted/50"
                  >
                    <td className="px-2 py-1 font-mono text-[10px]">
                      {spec.provider}/{spec.model}
                    </td>
                    <td className="px-2 py-1 text-right font-mono">
                      {formatTokens(spec.contextWindowSize)}
                    </td>
                    <td className="px-2 py-1 text-right font-mono">
                      ${spec.inputPrice.toFixed(2)}/M
                    </td>
                    <td className="px-2 py-1 text-right font-mono">
                      ${spec.outputPrice.toFixed(2)}/M
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
