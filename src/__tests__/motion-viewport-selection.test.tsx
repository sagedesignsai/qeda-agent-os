/**
 * __tests__/motion-viewport-selection.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Viewport modifiers map to additive/toggle selection; blank-canvas clicks clear it.
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { MotionViewport } from '@/components/motion/MotionViewport';
import { motionStore } from '@/hooks/use-motion-store';
import { createStarterMotionDocument } from '@/lib/motion/defaults';
import { buildMotionSceneCreation } from '@/lib/motion/scene-create';

jest.mock('../../systems/motion/src/renderer/components/motion/scene/MotionSceneCanvas', () => ({
  MotionSceneCanvas: (props: {
    onSelectNode?: (
      id: string | null,
      modifiers?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
    ) => void;
    onTransformNode?: (id: string, transform: { position: [number, number, number]; rotation: [number, number, number]; scale: [number, number, number] }) => void;
    showEditorStage?: boolean;
  }) => (
    <div
      data-testid="motion-scene-canvas"
      data-editor-stage={String(props.showEditorStage)}
    >
      <button onClick={() => props.onSelectNode?.('product')}>
        Select Product in viewport
      </button>
      <button
        onClick={() => props.onTransformNode?.('product', {
          position: [1, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
        })}
      >
        Move Product in viewport
      </button>
      <button
        onClick={() =>
          props.onSelectNode?.('title', {
            shiftKey: true,
            ctrlKey: false,
            metaKey: false,
          })
        }
      >
        Add Title in viewport
      </button>
      <button
        onClick={() =>
          props.onSelectNode?.('product', {
            shiftKey: false,
            ctrlKey: true,
            metaKey: false,
          })
        }
      >
        Toggle Product in viewport
      </button>
      <button onClick={() => props.onSelectNode?.(null)}>
        Clear viewport selection
      </button>
    </div>
  ),
}));

beforeAll(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    value: ResizeObserverMock,
  });
});

beforeEach(() =>
  motionStore.loadDocument(
    createStarterMotionDocument('2026-01-01T00:00:00.000Z'),
  ),
);

beforeEach(() => motionStore.setAutoKeyEnabled(false));

describe('Motion viewport selection', () => {
  it('does not add an unlisted editor floor to the scene', () => {
    render(<MotionViewport />);

    expect(screen.getByTestId('motion-scene-canvas')).toHaveAttribute(
      'data-editor-stage',
      'false',
    );
  });

  it('supports additive and toggle selection and clears on an empty-space click', () => {
    render(<MotionViewport />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Select Product in viewport' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Add Title in viewport' }),
    );
    expect(motionStore.getSnapshot().selection).toEqual({
      kind: 'node',
      nodeId: 'title',
      selectedNodeIds: ['product', 'title'],
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Toggle Product in viewport' }),
    );
    expect(motionStore.getSnapshot().selection).toEqual({
      kind: 'node',
      nodeId: 'title',
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Clear viewport selection' }),
    );
    expect(motionStore.getSnapshot().selection).toBeNull();
  });

  it('auto-keys a gizmo transform instead of overwriting the base pose', () => {
    motionStore.setAutoKeyEnabled(true);
    render(<MotionViewport />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Product in viewport' }));

    const doc = motionStore.getDocument();
    expect(doc.scene.nodes.find((node) => node.id === 'product')?.transform.position[0]).toBe(0);
    const channel = doc.timeline.clips
      .flatMap((clip) => clip.channels)
      .find((item) => item.targetId === 'product' && item.property === 'position.x');
    expect(channel?.keyframes.some((key) => key.time === 0 && key.value === 1)).toBe(true);
    act(() => motionStore.setAutoKeyEnabled(false));
  });
});

describe('Motion viewport scene switching', () => {
  it('leaves scene switching to the timeline instead of a preview tab strip', () => {
    const doc = motionStore.getDocument();
    const creation = buildMotionSceneCreation(doc, false);
    motionStore.commit(creation.label, [creation.op]);

    render(<MotionViewport />);

    expect(
      screen.queryByRole('tablist', { name: 'Scenes' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add scene' }),
    ).not.toBeInTheDocument();
  });
});
