import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { AppSidebar } from '@/components/AppSidebar';
import { CommandPalette } from '@/components/CommandPalette';
import { SettingsDialog } from '@/components/settings/SettingsDialog';
import {
  OPEN_SETTINGS_EVENT,
  type OpenSettingsDetail,
} from '@/components/settings/settings-navigation';
import type { SettingsSectionId } from '@/components/settings/settings-sections';
import { GenerateNotebookProvider } from '@/components/GenerateNotebookDialog';
import { OnboardingDialog } from '@/components/onboarding/OnboardingDialog';
import { SpotlightTour } from '@/components/tour/SpotlightTour';
import { useSpotlightTour } from '@/components/tour/useSpotlightTour';
import { useProjects } from '@/hooks/use-projects';
import { useAppStore } from '@/stores/app-store';
import { FocusRuntime } from '@/components/focus/FocusRuntime';
import { AutonomousHUD } from '@/components/autonomous/AutonomousHUD';

/** The Inbox is seeded for every install, so it does not count as a project. */
const INBOX_PROJECT_ID = 'inbox';

export function AppLayout() {
  const navigate = useNavigate();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<
    SettingsSectionId | undefined
  >();
  const [settingsFocusId, setSettingsFocusId] = useState<string | undefined>();

  const openSettings = useCallback(
    (section?: SettingsSectionId, focusId?: string) => {
      setSettingsSection(section);
      setSettingsFocusId(focusId);
      setSettingsOpen(true);
    },
    [],
  );

  const handleSettingsOpenChange = useCallback((next: boolean) => {
    setSettingsOpen(next);
    // Drop a one-shot deep link once the dialog closes; a plain ⌘, reopen keeps
    // whichever section the user last looked at.
    if (!next) {
      setSettingsSection(undefined);
      setSettingsFocusId(undefined);
    }
  }, []);

  // Surfaces outside the dialog can open a specific card without importing the
  // dialog (see settings-navigation.ts#openSettingsSection).
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<OpenSettingsDetail | undefined>)
        .detail;
      openSettings(detail?.section, detail?.focusId);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
  }, [openSettings]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** null while we don't yet know; false until the user finishes onboarding. */
  const [onboardingCompleted, setOnboardingCompleted] = useState<
    boolean | null
  >(null);
  /** Latched: decided once, only lowered by an explicit close. */
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const { rollups, loading: projectsLoading } = useProjects();
  const tour = useSpotlightTour();

  // A brand-new install should meet the welcome flow once. Gating on "no real
  // projects yet" too means an existing user upgrading into this build never
  // sees it, even though they have no `onboardingCompleted` flag stored.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const s = await window.electron.ipc.invoke<{
          onboardingCompleted?: boolean;
        }>('settings:get');
        if (!cancelled) setOnboardingCompleted(s?.onboardingCompleted === true);
      } catch {
        if (!cancelled) setOnboardingCompleted(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const hasRealProject = rollups.some((r) => r.project.id !== INBOX_PROJECT_ID);
  // Decide eligibility exactly once. If we kept recomputing, creating the first
  // project inside the flow would flip `hasRealProject` and slam the dialog shut
  // before the final step could be seen.
  useEffect(() => {
    if (onboardingChecked) return;
    if (onboardingCompleted === null || projectsLoading) return;
    setOnboardingChecked(true);
    if (onboardingCompleted === false && !hasRealProject) {
      setShowOnboarding(true);
    }
  }, [onboardingChecked, onboardingCompleted, projectsLoading, hasRealProject]);

  // Global keyboard shortcuts: ⌘K / Ctrl+K opens the palette, ⌘, opens settings.
  // (The sidebar's own ⌘B toggle is registered by SidebarProvider.)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (mod && event.key === ',') {
        event.preventDefault();
        openSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openSettings]);

  // Synchronize the cross-feature app store with IPC change broadcasts
  useEffect(() => {
    const unsubTasks = window.electron.ipc.on('tasks:changed', () => {
      const { focusedTaskId, setFocusedTaskId } = useAppStore.getState();
      if (focusedTaskId) {
        void setFocusedTaskId(focusedTaskId);
      }
    });

    const unsubTerminal = window.electron.ipc.on(
      'terminal:goal-done',
      (data: unknown) => {
        const payload = data as
          | { sessionId: string; taskId: string }
          | undefined;
        if (payload?.taskId) {
          const { focusedTask, setFocusedTask } = useAppStore.getState();
          if (focusedTask?.id === payload.taskId) {
            setFocusedTask({ ...focusedTask, status: 'done' });
          }
        }
      },
    );

    return () => {
      unsubTasks();
      unsubTerminal();
    };
  }, []);

  return (
    <GenerateNotebookProvider>
      {/* Total expanded rail width = 3rem Activity Bar + 14rem Side Panel.
          Collapsed state automatically shrinks to `--sidebar-width-icon` (3rem). */}
      <SidebarProvider
        defaultOpen={false}
        className="h-svh overflow-hidden bg-sidebar"
        style={{ '--sidebar-width': '17rem' } as CSSProperties}
      >
        <AppSidebar
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onOpenSettings={() => openSettings()}
        />

        {/* The floating variant no longer frames the main area, so the inset
            treatment (gutter + rounded, ringed panel) is applied explicitly. */}
        <SidebarInset className="min-w-0 flex-1 flex-col overflow-hidden md:m-2 md:ml-0 md:rounded-xl md:shadow-sm md:ring-1 md:ring-sidebar-border">
          <Outlet />
        </SidebarInset>

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          onOpenSettings={() => openSettings()}
        />

        <FocusRuntime />

        <AutonomousHUD />

        <SettingsDialog
          open={settingsOpen}
          onOpenChange={handleSettingsOpenChange}
          initialSection={settingsSection}
          initialFocusId={settingsFocusId}
        />

        <OnboardingDialog
          open={showOnboarding}
          onClose={() => {
            setOnboardingCompleted(true);
            setShowOnboarding(false);
          }}
          onOpenProject={(id) => {
            setOnboardingCompleted(true);
            setShowOnboarding(false);
            navigate(`/projects/${id}`);
          }}
        />

        {tour.showTour && tour.step && (
          <SpotlightTour
            step={tour.step}
            currentStep={tour.currentStep}
            totalSteps={tour.totalSteps}
            onNext={tour.nextStep}
            onPrev={tour.prevStep}
            onClose={tour.closeTour}
          />
        )}
      </SidebarProvider>
    </GenerateNotebookProvider>
  );
}
