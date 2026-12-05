/**
 * components/sidebar/SubmenuHeader.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * VS Code-style section header for the contextual Side Panel:
 *   • Uppercase tracked section title (e.g. CHAT & RESEARCH, PROJECTS)
 *   • Optional primary `+` action button (New chat / project / notebook / etc.)
 *   • Collapse-panel button (`⌘B`) to tuck the panel back to the Activity Bar
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { PanelLeftCloseIcon, PlusIcon } from 'lucide-react';
import { useSidebar } from '@/components/ui/sidebar';

export interface SubmenuHeaderProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function SubmenuHeader({
  title,
  actionLabel,
  onAction,
}: SubmenuHeaderProps) {
  const { toggleSidebar } = useSidebar();

  return (
    <div className="flex h-9 shrink-0 items-center justify-between border-b border-sidebar-border/60 px-3">
      <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/75">
        {title}
      </span>
      <div className="flex items-center gap-0.5">
        {onAction && actionLabel && (
          <button
            type="button"
            onClick={onAction}
            title={actionLabel}
            aria-label={actionLabel}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <PlusIcon className="size-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={toggleSidebar}
          title="Collapse panel (⌘B)"
          aria-label="Collapse panel"
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <PanelLeftCloseIcon className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
