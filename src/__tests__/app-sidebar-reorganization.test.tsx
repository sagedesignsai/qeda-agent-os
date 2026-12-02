/**
 * __tests__/app-sidebar-reorganization.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Verifies the reorganized AppSidebar navigation groups, collapsible Studio &
 * Media section, inline New chat action, pinned Search trigger across Level-2
 * submenus, and interactive footer controls.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppSidebar } from '@/components/AppSidebar';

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

describe('AppSidebar reorganized navigation & footer', () => {
  it('renders the 4 workflow groups with Studio & Media collapsed by default', async () => {
    renderSidebar('/tasks');

    expect(await screen.findByText('Workspace')).toBeInTheDocument();
    expect(screen.getByText('Knowledge')).toBeInTheDocument();
    expect(screen.getByText('Build & Outreach')).toBeInTheDocument();
    expect(screen.getByText('Studio & Media')).toBeInTheDocument();

    // Workspace, Knowledge, and Build & Outreach items are visible.
    expect(screen.getByText('Chat & Research')).toBeInTheDocument();
    expect(screen.getByText('Projects')).toBeInTheDocument();
    expect(screen.getByText('Tasks')).toBeInTheDocument();
    expect(screen.getByText('Notebooks')).toBeInTheDocument();
    expect(screen.getByText('Documents')).toBeInTheDocument();
    expect(screen.getByText('Builder')).toBeInTheDocument();
    expect(screen.getByText('Terminal')).toBeInTheDocument();
    expect(screen.getByText('Presence')).toBeInTheDocument();

    // Studio & Media starts collapsed on non-studio routes.
    expect(screen.queryByText('Showcase Studio')).not.toBeInTheDocument();

    // Clicking Studio & Media expands it and persists preference.
    fireEvent.click(screen.getByText('Studio & Media'));
    expect(await screen.findByText('Showcase Studio')).toBeInTheDocument();
    expect(screen.getByText('Motion')).toBeInTheDocument();
    expect(screen.getByText('Trace')).toBeInTheDocument();
    expect(screen.getByText('Music')).toBeInTheDocument();
  });

  it('auto-expands Studio & Media when visiting a studio route', async () => {
    renderSidebar('/studio');

    expect(await screen.findByText('Showcase Studio')).toBeInTheDocument();
    expect(screen.getByText('Motion')).toBeInTheDocument();
  });

  it('navigates to /chat via the inline New chat action while preserving project scope', async () => {
    renderSidebar('/tasks?project=proj-1');

    const newChatBtn = await screen.findByRole('button', { name: 'New chat' });
    fireEvent.click(newChatBtn);

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/chat?project=proj-1',
      );
    });
  });

  it('pins Search in the header even inside Level-2 submenus and makes model readout clickable', async () => {
    const onOpenCommandPalette = jest.fn();
    const onOpenSettings = jest.fn();

    renderSidebar('/chat', { onOpenCommandPalette, onOpenSettings });

    // Level-2 Chat submenu is active, yet Search remains pinned in header.
    expect(await screen.findByText('Main menu')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Search…'));
    expect(onOpenCommandPalette).toHaveBeenCalledTimes(1);

    // Model readout in footer opens Settings when clicked.
    const modelButton = await screen.findByText('llama-3.3-70b-versatile');
    fireEvent.click(modelButton.closest('button')!);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    // Theme toggle sits in the footer utility row alongside Settings.
    expect(screen.getByRole('button', { name: 'Toggle theme' })).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });
});
