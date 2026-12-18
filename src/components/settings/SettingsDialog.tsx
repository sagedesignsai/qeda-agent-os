/**
 * components/settings/SettingsDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The application settings shell: a section rail on the left, one section
 * rendered on the right.
 *
 * Three deliberate departures from the stock shadcn sidebar-in-a-dialog recipe,
 * each forced by something in this codebase:
 *
 * 1. NO nested <SidebarProvider>. AppLayout already wraps the whole app in one
 *    (renderer/components/AppLayout.tsx) and renders this dialog inside it. A
 *    second provider registers a *second* ⌘B/Ctrl+B listener that calls
 *    preventDefault() (ui/sidebar.tsx), so pressing ⌘B with Settings open would
 *    collapse the app rail behind the dialog. The primitives would also inherit
 *    AppLayout's 14rem --sidebar-width and paint bg-sidebar (the rail surface)
 *    inside a bg-popover dialog. A plain <nav> avoids all of it and uses the
 *    same tokens as the rest of the dialog.
 *
 * 2. <button> rather than the recipe's <a href="#">. asChild resolves through
 *    Slot.Root, so an anchor would navigate on click; a settings rail is a
 *    button list. It is marked with aria-current rather than role="tab",
 *    because tabs would oblige us to implement roving arrow-key focus.
 *
 * 3. Sections mount on first visit, then stay mounted with inactive ones hidden.
 *    This preserves a half-typed API key without running effects for panels the
 *    user never visits. `hidden` keeps inactive panels out of the accessibility
 *    tree too.
 *
 * Each section saves only its own fields — `settings:save` merges rather than
 * replaces (main/ipc/handlers.ts), so sections cannot clobber each other.
 *
 * Deep links: AppLayout passes `initialSection`/`initialFocusId` when a surface
 * outside the dialog opens it (see settings-navigation.ts). Views inside the
 * dialog use `useSettingsNavigation()`; the navigation value is created here so
 * `section` stays the single source of truth.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { SettingsStoreProvider } from './settings-store';
import { AppearanceProvider } from '@/hooks/use-appearance';
import { ModelsView } from './views/ModelsView';
import { IntegrationsView } from './views/IntegrationsView';
import { BuilderMcpView } from './views/BuilderMcpView';
import { EmbeddingsView } from './views/EmbeddingsView';
import { AppearanceView } from './views/AppearanceView';
import { ComputerUseView } from './views/ComputerUseView';
import { ApprovalsView } from './views/ApprovalsView';
import { OllamaView } from './views/OllamaView';
import { TerminalView } from './views/TerminalView';
import { SkillsView } from './views/SkillsView';
import { ChatGPTAccountsProvider } from './chatgpt-accounts';
import {
  SettingsNavigationContext,
  type SettingsNavigationValue,
} from './settings-navigation';
import { SECTIONS, type SettingsSectionId } from './settings-sections';
import { cn } from '@/lib/utils';

const OfflineModelsView = lazy(() =>
  import('./views/OfflineModelsView.js').then((module) => ({
    default: module.OfflineModelsView,
  })),
);

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Section to show the next time the dialog opens. */
  initialSection?: SettingsSectionId;
  /** Element id (e.g. an integration card) to focus after switching. */
  initialFocusId?: string;
}

export function SettingsDialog({
  open,
  onOpenChange,
  initialSection,
  initialFocusId,
}: SettingsDialogProps) {
  const [section, setSection] = useState<SettingsSectionId>(
    () => initialSection ?? 'models',
  );
  const [visitedSections, setVisitedSections] = useState<
    Set<SettingsSectionId>
  >(() => new Set([initialSection ?? 'models']));
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const active = SECTIONS.find((entry) => entry.id === section) ?? SECTIONS[0];

  // A deep link can arrive while the dialog is already open (e.g. an error
  // action), so this watches the props rather than only the open transition.
  useEffect(() => {
    if (!open) {
      const nextSection = initialSection ?? 'models';
      setSection(nextSection);
      setVisitedSections(new Set([nextSection]));
      setPendingFocus(null);
      return;
    }
    if (initialSection) {
      setSection(initialSection);
      setVisitedSections((previous) => new Set(previous).add(initialSection));
    }
    if (initialFocusId) setPendingFocus(initialFocusId);
  }, [open, initialSection, initialFocusId]);

  // Inactive panels are `hidden`; after the section switch commits, scroll the
  // card into view and move focus so keyboard users land where the link said.
  useEffect(() => {
    if (!pendingFocus) return;
    const element = document.getElementById(pendingFocus);
    if (!element) return;
    element.scrollIntoView?.({ block: 'center' });
    if (element instanceof HTMLElement) element.focus({ preventScroll: true });
    setPendingFocus(null);
  }, [pendingFocus, section]);

  const visitSection = useCallback((next: SettingsSectionId) => {
    setSection(next);
    setVisitedSections((previous) => {
      if (previous.has(next)) return previous;
      return new Set(previous).add(next);
    });
  }, []);

  const goToSection = useCallback<SettingsNavigationValue['goToSection']>(
    (next, options) => {
      visitSection(next);
      if (options?.focusId) setPendingFocus(options.focusId);
    },
    [visitSection],
  );

  const navigation = useMemo<SettingsNavigationValue>(
    () => ({ goToSection }),
    [goToSection],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(85vh,36rem)] w-full max-w-5xl flex-col gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <DialogDescription className="sr-only">
          Configure {active.label.toLowerCase()}.
        </DialogDescription>

        <SettingsStoreProvider active={open}>
          <AppearanceProvider>
            <ChatGPTAccountsProvider>
              <SettingsNavigationContext.Provider value={navigation}>
                <div className="flex min-h-0 flex-1">
                  {/* Section rail */}
                  <nav
                    aria-label="Settings sections"
                    className="flex w-44 shrink-0 flex-col gap-1 overflow-y-auto border-r border-border bg-muted/30 p-3"
                  >
                    {SECTIONS.map(({ id, label, icon: Icon }) => {
                      const isActive = id === section;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => visitSection(id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={cn(
                            'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                            'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                            isActive
                              ? 'bg-accent font-medium text-accent-foreground'
                              : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                          )}
                        >
                          <Icon className="size-4 shrink-0" />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </nav>

                  {/* Section body */}
                  <div className="flex min-w-0 flex-1 flex-col">
                    {/* `pr-12` clears the DialogContent's absolutely positioned
                        close button, which sits at top-2 right-2. */}
                    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4 pr-12">
                      <span className="text-xs text-muted-foreground">
                        Settings
                      </span>
                      <span
                        aria-hidden
                        className="text-xs text-muted-foreground/50"
                      >
                        /
                      </span>
                      <h2 className="truncate text-sm font-medium">
                        {active.label}
                      </h2>
                    </header>

                    <div className="min-h-0 flex-1 overflow-y-auto p-4">
                      {/* Panel wrappers keep stable ids; contents mount on first
                          visit and remain mounted while the dialog is open. */}
                      <div
                        id="settings-panel-models"
                        hidden={section !== 'models'}
                      >
                        {visitedSections.has('models') && <ModelsView />}
                      </div>
                      <div
                        id="settings-panel-integrations"
                        hidden={section !== 'integrations'}
                      >
                        {visitedSections.has('integrations') && (
                          <IntegrationsView />
                        )}
                      </div>
                      <div
                        id="settings-panel-ollama"
                        hidden={section !== 'ollama'}
                      >
                        {visitedSections.has('ollama') && <OllamaView />}
                      </div>
                      <div
                        id="settings-panel-offline"
                        hidden={section !== 'offline'}
                      >
                        {visitedSections.has('offline') && (
                          <Suspense
                            fallback={
                              <div
                                className="py-8 text-sm text-muted-foreground"
                                role="status"
                              >
                                Loading Offline Models…
                              </div>
                            }
                          >
                            <OfflineModelsView />
                          </Suspense>
                        )}
                      </div>
                      <div
                        id="settings-panel-builder"
                        hidden={section !== 'builder'}
                      >
                        {visitedSections.has('builder') && <BuilderMcpView />}
                      </div>
                      <div
                        id="settings-panel-approvals"
                        hidden={section !== 'approvals'}
                      >
                        {visitedSections.has('approvals') && <ApprovalsView />}
                      </div>
                      <div id="settings-panel-skills" hidden={section !== 'skills'}>
                        {visitedSections.has('skills') && <SkillsView />}
                      </div>
                      <div
                        id="settings-panel-terminal"
                        hidden={section !== 'terminal'}
                      >
                        {visitedSections.has('terminal') && <TerminalView />}
                      </div>
                      <div
                        id="settings-panel-embeddings"
                        hidden={section !== 'embeddings'}
                      >
                        {visitedSections.has('embeddings') && (
                          <EmbeddingsView />
                        )}
                      </div>
                      <div
                        id="settings-panel-computeruse"
                        hidden={section !== 'computeruse'}
                      >
                        {visitedSections.has('computeruse') && (
                          <ComputerUseView />
                        )}
                      </div>
                      <div
                        id="settings-panel-appearance"
                        hidden={section !== 'appearance'}
                      >
                        {visitedSections.has('appearance') && (
                          <AppearanceView />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </SettingsNavigationContext.Provider>
            </ChatGPTAccountsProvider>
          </AppearanceProvider>
        </SettingsStoreProvider>
      </DialogContent>
    </Dialog>
  );
}
