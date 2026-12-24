/**
 * components/copilot/CopilotTokenBadge.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Compact session-level token counter for the copilot chat footer.
 *
 * Sits in the PromptInputTools area (between Clear and Submit) and shows the
 * running token total for the current conversation. Renders nothing until at
 * least one assistant turn has usage data, keeping the footer clean on first
 * open.
 *
 * Usage:
 *   <CopilotTokenBadge messages={messages} />
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { UIMessage } from 'ai';
import { ZapIcon } from 'lucide-react';

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../../src/components/ui/tooltip.js';
import {
  useSessionUsageSummary,
  formatTokens,
} from '../../../src/hooks/use-message-usage.js';

export interface CopilotTokenBadgeProps {
  messages: UIMessage[];
  /** Override tooltip side (default "top") */
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right';
}

export function CopilotTokenBadge({
  messages,
  tooltipSide = 'top',
}: CopilotTokenBadgeProps) {
  const summary = useSessionUsageSummary(messages);

  // Don't render until we have at least one metered turn
  if (summary.turnCount === 0) return null;

  const costDisplay =
    summary.totalCost < 0.0001
      ? '< $0.0001'
      : `$${summary.totalCost.toFixed(4)}`;

  const tooltipContent = (
    <div className="space-y-1 text-xs min-w-[160px]">
      <p className="font-semibold text-foreground border-b border-border/40 pb-1 mb-1">
        Session usage
      </p>
      <div className="flex justify-between gap-4">
        <span className="text-muted-foreground">Turns</span>
        <span className="font-medium">{summary.turnCount}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-muted-foreground">Tokens</span>
        <span className="font-medium">{summary.totalTokens.toLocaleString()}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-muted-foreground">Cost</span>
        <span className="font-medium">{costDisplay}</span>
      </div>
      {Object.entries(summary.byProvider).length > 0 && (
        <>
          <p className="text-muted-foreground border-t border-border/40 pt-1 mt-1 font-medium">
            By provider
          </p>
          {Object.entries(summary.byProvider).map(([provider, data]) => (
            <div key={provider} className="flex justify-between gap-4">
              <span className="text-muted-foreground truncate max-w-[80px]">
                {provider}
              </span>
              <span className="font-medium tabular-nums">
                {formatTokens((data as { tokens: number }).tokens)}
              </span>
            </div>
          ))}
        </>
      )}
    </div>
  );

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            role="status"
            aria-label={`${summary.totalTokens} tokens used this session`}
            className="inline-flex items-center gap-1 rounded-full bg-gradient-to-br from-amber-500/8 to-orange-500/8 px-2 py-1 text-[10px] font-medium text-amber-600/80 ring-1 ring-amber-200/30 transition-colors hover:from-amber-500/15 hover:to-orange-500/15 hover:ring-amber-200/60 cursor-default select-none dark:text-amber-500/70 dark:ring-amber-500/20"
          >
            <ZapIcon className="h-2.5 w-2.5 shrink-0" />
            <span className="tabular-nums">{formatTokens(summary.totalTokens)}</span>
          </div>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide} className="max-w-[200px]">
          {tooltipContent}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
