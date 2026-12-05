import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { BuilderMainHeader } from '@/components/builder/BuilderMainHeader';
import { SidebarProvider } from '@/components/ui/sidebar';
import type { BuilderWorkspace } from '@/lib/builder/workspace';
import type { CodeProject } from '@/main/ipc/channels';

type BuilderMainHeaderProps = ComponentProps<typeof BuilderMainHeader>;

const workspace: BuilderWorkspace = {
  directory: '/repos/app',
  name: 'app',
  branch: 'feature/header',
  dirty: true,
  changedFileCount: 2,
  worktreePath: '/tmp/app-worktree',
};

const codeProject: CodeProject = {
  id: 'code-project-1',
  project_id: 'project-1',
  name: 'Marketing Website',
  directory: '/repos/marketing-website',
  source: 'existing',
  remote_url: null,
  index_status: 'ready',
  indexed_files: 42,
  indexed_at: 1,
  index_error: null,
  created_at: 1,
  updated_at: 1,
};

function renderHeader(overrides: Partial<BuilderMainHeaderProps> = {}) {
  const props: BuilderMainHeaderProps = {
    projectName: 'Qeda',
    projectRepoPath: '/repos/qeda',
    projectId: 'project-1',
    codeProjects: [],
    codeProjectsLoading: false,
    codeProjectsBusy: false,
    indexingId: null,
    workspace,
    surface: 'preview' as const,
    onSurfaceChange: jest.fn(),
    changesCount: 2,
    previewUrl: null,
    previewStarting: false,
    canStartPreview: true,
    runtimeStatus: { state: 'connected', message: 'Connected.' },
    runtimeLoading: false,
    onChooseWorkspace: jest.fn(),
    onLinkExistingCodeProject: jest.fn(),
    onOpenCodeProject: jest.fn(),
    onOpenTerminal: jest.fn(),
    onProvisionCodeProject: jest.fn(),
    onIndexCodeProject: jest.fn(),
    onStartPreview: jest.fn(),
    onOpenPreview: jest.fn(),
    ...overrides,
  };

  const view = render(
    <SidebarProvider>
      <BuilderMainHeader {...props} />
    </SidebarProvider>,
  );

  return { props, unmount: view.unmount };
}

describe('BuilderMainHeader', () => {
  beforeAll(() => {
    window.PointerEvent = window.MouseEvent as unknown as typeof PointerEvent;
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    window.HTMLElement.prototype.scrollIntoView = jest.fn();
    window.HTMLElement.prototype.hasPointerCapture = jest.fn(() => false);
    window.HTMLElement.prototype.releasePointerCapture = jest.fn();
    window.HTMLElement.prototype.setPointerCapture = jest.fn();
  });

  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: () => ({
        matches: false,
        media: '',
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }),
    });
  });

  it('shows workspace safety context and controls the selected surface', async () => {
    const { props } = renderHeader();

    expect(screen.getByText('app')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Choose Builder codebase, currently app',
      }),
    ).not.toHaveTextContent('feature/header');
    expect(screen.getByText('Isolated')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview surface' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Code surface' }));
    expect(props.onSurfaceChange).toHaveBeenCalledWith('code');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Choose Builder codebase, currently app',
      }),
    );
    fireEvent.click(
      await screen.findByRole('option', { name: /Choose a folder/ }),
    );
    expect(props.onChooseWorkspace).toHaveBeenCalledWith(null);
  });

  it('shows a project-only codebase label on one line', () => {
    renderHeader({ workspace: null });

    const picker = screen.getByRole('button', {
      name: 'Choose Builder codebase, currently Qeda',
    });
    expect(picker).toHaveTextContent('Qeda');
    expect(picker).not.toHaveTextContent('Project: Qeda');
  });

  it('searches linked codebases and runs the selected build action', async () => {
    const { props } = renderHeader({ codeProjects: [codeProject] });

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Choose Builder codebase, currently app',
      }),
    );

    const search = await screen.findByPlaceholderText(
      'Search codebases or actions...',
    );
    expect(search).toHaveAttribute('aria-label', 'Search codebases or actions');
    fireEvent.change(search, { target: { value: 'marketing-website' } });
    fireEvent.click(
      await screen.findByRole('option', { name: /Build in Marketing Website/ }),
    );

    expect(props.onOpenCodeProject).toHaveBeenCalledWith(codeProject);
  });

  it('exposes searchable project actions from the centered command bar', async () => {
    const { props } = renderHeader();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Choose Builder codebase, currently app',
      }),
    );

    const search = await screen.findByPlaceholderText(
      'Search codebases or actions...',
    );
    expect(search).toHaveAttribute('aria-label', 'Search codebases or actions');
    fireEvent.change(search, { target: { value: 'clone' } });
    expect(
      await screen.findByRole('option', { name: /Clone a repository/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /New project/ })).toBeNull();

    fireEvent.change(search, { target: { value: 'link existing' } });
    fireEvent.click(
      await screen.findByRole('option', {
        name: /Link an existing repository/,
      }),
    );
    expect(props.onLinkExistingCodeProject).toHaveBeenCalled();
  });

  it('runs codebase indexing and project creation from the command bar', async () => {
    const { props } = renderHeader({ codeProjects: [codeProject] });

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Choose Builder codebase, currently app',
      }),
    );
    let search = await screen.findByPlaceholderText(
      'Search codebases or actions...',
    );
    fireEvent.change(search, { target: { value: 're-index' } });
    fireEvent.click(
      await screen.findByRole('option', {
        name: /Re-index Marketing Website/,
      }),
    );
    expect(props.onIndexCodeProject).toHaveBeenCalledWith(codeProject.id);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Choose Builder codebase, currently app',
      }),
    );
    search = await screen.findByPlaceholderText(
      'Search codebases or actions...',
    );
    fireEvent.change(search, { target: { value: 'new project' } });
    fireEvent.click(
      await screen.findByRole('option', { name: /New project/ }),
    );

    fireEvent.change(await screen.findByLabelText('Folder name'), {
      target: { value: 'new-app' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Create/ }));
    expect(props.onProvisionCodeProject).toHaveBeenCalledWith({
      name: 'new-app',
      source: 'created',
    });
  });

  it('labels sandbox workspaces distinctly from isolated worktrees', () => {
    renderHeader({ workspace: { ...workspace, sandbox: true } });

    expect(screen.getByText('Sandbox')).toBeInTheDocument();
    expect(screen.queryByText('Isolated')).not.toBeInTheDocument();
  });

  it('starts a preview or opens the current preview from the toolbar', () => {
    const { props: startProps, unmount } = renderHeader();
    fireEvent.click(screen.getByRole('button', { name: 'Start local preview' }));
    expect(startProps.onStartPreview).toHaveBeenCalled();
    unmount();

    const { props: openProps } = renderHeader({
      previewUrl: 'http://localhost:3000',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open local preview' }));
    expect(openProps.onOpenPreview).toHaveBeenCalledWith('http://localhost:3000');
  });
});