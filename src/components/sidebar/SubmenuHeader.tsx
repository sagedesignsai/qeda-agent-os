/**
 * components/sidebar/SubmenuHeader.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared "Main menu" back row for all Level-2 sidebar submenus, keeping
 * button sizing, icon alignment, and section orientation uniform.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { ArrowLeftIcon } from 'lucide-react';
import {
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';

export interface SubmenuBackItemProps {
  onBack: () => void;
  sectionLabel?: string;
}

export function SubmenuBackItem({
  onBack,
  sectionLabel,
}: SubmenuBackItemProps) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        onClick={onBack}
        className="text-sidebar-foreground/80 hover:text-sidebar-foreground"
      >
        <ArrowLeftIcon />
        <span>Main menu</span>
        {sectionLabel && (
          <span className="ml-auto text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            {sectionLabel}
          </span>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
