/**
 * __tests__/app-sidebar-reorganization.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Verifies the VS Code-style AppSidebar split layout:
 *   • Persistent Activity Bar with Search, section icons, ThemeToggle & Settings
 *   • Contextual Side Panel with section submenus (Chat, Projects, etc.) and
 *     Explorer navigation on single-canvas routes
 *   • Clicking an active Activity Bar icon toggles the Side Panel open/closed
 *   • Grouped Explorer navigation with collapsible Studio & Media
 *   • Clickable AI model readout in the Side Panel footer
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppSidebar } from '@/components/AppSidebar';
import type { Task } from '@/main/ipc/channels';

beforeEach(() => {
  window.localStorage.clear();

  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });

  Object.defineProperty(window, 'electron', {
    writable: true,
    value: {
      ipc: {
        invoke: jest.fn((channel: string) => {
          if (channel === 'projects:rollups') return Promise.resolve([]);
          if (channel === 'settings:get') {
            return Promise.resolve({
              activeProvider: 'groq',
              activeModel: 'llama-3.3-70b-versatile',
            });
          }
          if (channel === 'sessions:list') return Promise.resolve([]);
          if (channel === 'projects:get')
            return Promise.resolve({ id: 'proj-1', name: 'Project' });
          return Promise.resolve(undefined);
        }),
        on: () => () => {},
        once: () => {},
      },
    },
  });

  window.PointerEvent = window.MouseEvent as unknown as typeof PointerEvent;
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn(() => false);
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
  window.HTMLElement.prototype.setPointerCapture = jest.fn();
});

function LocationDisplay() {
  const location = useLocation();
  return (
    <div data-testid="location">
      {location.pathname}
      {location.search}
    </div>
  );
}

function renderSidebar(
  initialUrl = '/tasks',
  handlers: {
    onOpenCommandPalette?: jest.Mock;
    onOpenSettings?: jest.Mock;
  } = {},
) {
  const onOpenCommandPalette = handlers.onOpenCommandPalette ?? jest.fn();
  const onOpenSettings = handlers.onOpenSettings ?? jest.fn();

  render(
    <MemoryRouter initialEntries={[initialUrl]}>
      <TooltipProvider>
        <SidebarProvider>
          <AppSidebar
            onOpenCommandPalette={onOpenCommandPalette}
            onOpenSettings={onOpenSettings}
          />
          <Routes>
            <Route path="*" element={<LocationDisplay />} />
          </Routes>
        </SidebarProvider>
      </TooltipProvider>
    </MemoryRouter>,
  );

  return { onOpenCommandPalette, onOpenSettings };
}

const TEST_TIMEOUT = 20_000;

describe('AppSidebar VS Code Activity Bar + Side Panel', () => {
  it(
    'renders the Explorer panel with 4 workflow groups and Studio & Media collapsed by default',
    async () => {
      renderSidebar('/presence');

      expect(await screen.findByText('Explorer')).toBeInTheDocument();
      expect(screen.getByText('Workspace')).toBeInTheDocument();
      expect(screen.getByText('Knowledge')).toBeInTheDocument();
      expect(screen.getByText('Build & Outreach')).toBeInTheDocument();
      expect(screen.getByText('Studio & Media')).toBeInTheDocument();

      // Studio & Media starts collapsed on non-studio routes.
      expect(screen.queryByText('Showcase Studio')).not.toBeInTheDocument();

      // Clicking Studio & Media expands it.
      fireEvent.click(screen.getByText('Studio & Media'));
      expect(await screen.findByText('Showcase Studio')).toBeInTheDocument();
      expect(screen.getByText('Motion')).toBeInTheDocument();
      expect(screen.getByText('Trace')).toBeInTheDocument();
      expect(screen.getByText('Music')).toBeInTheDocument();
    },
    TEST_TIMEOUT,
  );

  it('shows the scoped Task Queue on the Tasks route', async () => {
    renderSidebar('/tasks?project=proj-1');

    expect(await screen.findByText('Tasks')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search tasks…')).toBeInTheDocument();
    expect(window.electron.ipc.invoke).toHaveBeenCalledWith('tasks:list', {
      projectId: 'proj-1',
    });
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/tasks?taskAction=create&project=proj-1',
      );
    });
  });

  it('searches the queue and hands task actions back to the Tasks page', async () => {
    const tasks: Task[] = [
      {
        id: 'recommended',
        title: 'Recommended task',
        description: '',
        status: 'backlog',
        priority: 1,
        due_at: null,
        estimate_mins: 15,
        project_id: 'proj-1',
        pomodoro_count: 0,
        autonomous: 0,
        position: 0,
        created_at: 1,
        updated_at: 1,
      },
      {
        id: 'second',
        title: 'Second task',
        description: '',
        status: 'backlog',
        priority: 3,
        due_at: null,
        estimate_mins: null,
        project_id: 'proj-1',
        pomodoro_count: 0,
        autonomous: 0,
        position: 1,
        created_at: 1,
        updated_at: 1,
      },
    ];
    (window.electron.ipc.invoke as jest.Mock).mockImplementation(
      (channel: string) => {
        if (channel === 'tasks:list') return Promise.resolve(tasks);
        if (channel === 'tasks:steps-progress') return Promise.resolve({});
        if (channel === 'projects:get')
          return Promise.resolve({ id: 'proj-1', name: 'Project' });
        if (channel === 'settings:get')
          return Promise.resolve({
            activeProvider: 'groq',
            activeModel: 'llama-3.3-70b-versatile',
          });
        if (channel === 'projects:rollups') return Promise.resolve([]);
        if (channel === 'sessions:list') return Promise.resolve([]);
        return Promise.resolve(undefined);
      },
    );

    renderSidebar('/tasks');

    expect(await screen.findByText('Recommended task')).toBeInTheDocument();
    expect(await screen.findByText('Second task')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search tasks…'), {
      target: { value: 'Second' },
    });
    expect(await screen.findByText('Second task')).toBeInTheDocument();
    expect(screen.queryByText('Recommended task')).not.toBeInTheDocument();

    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'Actions for Second task' }),
      { button: 0 },
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark complete' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/tasks?taskAction=move&taskId=second&taskStatus=done',
      );
    });
  });

  it('auto-expands Studio & Media in Explorer when visiting a studio route', async () => {
    renderSidebar('/studio');

    expect(await screen.findByText('Showcase Studio')).toBeInTheDocument();
    expect(screen.getByText('Motion')).toBeInTheDocument();
  });

  it('navigates to /chat via the inline New chat action while preserving project scope', async () => {
    renderSidebar('/chat?project=proj-1');

    const newChatBtn = await screen.findByRole('button', { name: 'New chat' });
    fireEvent.click(newChatBtn);

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/chat?project=proj-1',
      );
    });
  });

  it('keeps the Activity Bar visible in submenus and toggles the panel when clicking the active icon', async () => {
    const onOpenCommandPalette = jest.fn();
    const onOpenSettings = jest.fn();

    renderSidebar('/chat', { onOpenCommandPalette, onOpenSettings });

    // Contextual Side Panel shows ChatMenu with VS Code-style header.
    expect(await screen.findByText('Chat & Research')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search chats…')).toBeInTheDocument();

    // Activity Bar keeps Search, Settings, and ThemeToggle accessible.
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(onOpenCommandPalette).toHaveBeenCalledTimes(1);

    expect(
      screen.getByRole('button', { name: 'Toggle theme' }),
    ).toBeInTheDocument();

    // Clicking the model readout opens Settings.
    const modelButton = await screen.findByText('llama-3.3-70b-versatile');
    fireEvent.click(modelButton.closest('button')!);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    // Clicking the active Activity Bar icon collapses the Side Panel.
    fireEvent.click(screen.getByRole('button', { name: 'Chat & Research' }));
    await waitFor(() => {
      expect(
        screen.queryByPlaceholderText('Search chats…'),
      ).not.toBeInTheDocument();
    });

    // Clicking it again re-opens the Side Panel.
    fireEvent.click(screen.getByRole('button', { name: 'Chat & Research' }));
    expect(
      await screen.findByPlaceholderText('Search chats…'),
    ).toBeInTheDocument();
  });

  it('collapses the Side Panel when switching to a full-canvas route from the Activity Bar', async () => {
    renderSidebar('/chat');

    expect(await screen.findByPlaceholderText('Search chats…')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Showcase Studio' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/studio');
      expect(screen.queryByText('Explorer')).not.toBeInTheDocument();
    });
  });
});
