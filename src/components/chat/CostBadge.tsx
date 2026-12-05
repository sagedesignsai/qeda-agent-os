/**
 * components/chat/CostBadge.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Compact token + cost display for assistant messages.
 * Positioned bottom-right of message bubbles with optional tooltip.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { type MessageUsage } from '@/types/token-usage';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ZapIcon } from 'lucide-react';

export interface CostBadgeProps {
  usage: MessageUsage;
  compact?: boolean;
}

export function CostBadge({ usage, compact = false }: CostBadgeProps) {
  if (!usage) return null;

  const costCents = Math.round(usage.estimatedCost * 10000);
  const costDisplay =
    costCents < 1 ? '< $0.0001' : `$${(costCents / 10000).toFixed(4)}`;

  const tooltipContent = (
    <div className="space-y-1 text-xs">
      <div>
        <span className="font-medium">Provider:</span> {usage.provider}/
        {usage.model}
      </div>
      <div>
        <span className="font-medium">Input:</span> {usage.inputTokens} tokens
      </div>
      <div>
        <span className="font-medium">Output:</span> {usage.outputTokens} tokens
      </div>
      {usage.cacheReadTokens > 0 && (
        <div>
          <span className="font-medium">Cache Read:</span>{' '}
          {usage.cacheReadTokens} tokens
        </div>
      )}
      {usage.cacheCreatedTokens > 0 && (
        <div>
          <span className="font-medium">Cache Write:</span>{' '}
          {usage.cacheCreatedTokens} tokens
        </div>
      )}
      <div className="border-t border-border/40 pt-1">
        <span className="font-semibold">Total: {usage.totalTokens} tokens</span>
      </div>
      <div>
        <span className="font-semibold">Cost: {costDisplay}</span>
      </div>
    </div>
  );

  if (compact) {
    // Ultra-compact version: just the icon with tooltip
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center justify-center rounded-full bg-gradient-to-br from-amber-500/10 to-orange-500/10 p-1 transition-all hover:from-amber-500/20 hover:to-orange-500/20"
              aria-label={`${usage.totalTokens} tokens, ${costDisplay}`}
            >
              <ZapIcon className="h-3 w-3 text-amber-600" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="left">{tooltipContent}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  // Standard version: tokens + cost
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-br from-amber-500/5 to-orange-500/5 px-2 py-1 text-xs font-medium text-amber-700 ring-1 ring-amber-200/50 transition-all hover:from-amber-500/10 hover:to-orange-500/10 hover:ring-amber-200">
            <ZapIcon className="h-3 w-3" />
            <span>
              {usage.totalTokens} tokens · {costDisplay}
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="left">{tooltipContent}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
