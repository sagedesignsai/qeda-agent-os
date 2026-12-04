/**
 * __tests__/studio-primitive-inspector.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Generic inspector tests for native `itemType: 'primitive'` clips.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { ClipPropertiesSection } from '@/components/studio/inspector/sections/ClipPropertiesSection';
import { CORE_PACK } from '@/lib/studio/primitives/builtin-pack';
import { resolvePrimitiveVars } from '@/lib/studio/primitives/manifest';
import type { TimelineClip, TimelineTrack } from '@/lib/studio-types';

describe('PrimitiveInspectorSection', () => {
  const manifest = CORE_PACK.primitives.find(
    (m) => m.id === 'qeda.core/native-anchored-callout',
  )!;

  function makeClip(overrides: Record<string, unknown> = {}): {
    track: TimelineTrack;
    clip: TimelineClip;
  } {
    const clip: TimelineClip = {
      id: 'clip-prim-1',
      trackId: 'layer-overlays-1',
      itemType: 'primitive',
      name: manifest.title,
      startMs: 500,
      durationMs: manifest.durationMs,
      sourceStartMs: 0,
      sourceDurationMs: manifest.durationMs,
      payload: {
        primitive: {
          primitiveId: manifest.id,
          primitiveVersion: manifest.version,
          vars: resolvePrimitiveVars(manifest, overrides).vars,
        },
      },
    };
    const track: TimelineTrack = {
      id: 'layer-overlays-1',
      type: 'overlays',
      name: 'Overlays',
      locked: false,
      visible: true,
      clips: [clip],
    };
    return { track, clip };
  }

  it('keeps the rest of the clip payload when a variable changes', () => {
    const { track, clip } = makeClip({ title: 'Initial title' });
    const withTransform: TimelineClip = {
      ...clip,
      payload: {
        ...clip.payload,
        transform: { position: { x: 12, y: 4 } },
      },
    };
    const onUpdateClip = jest.fn();

    render(
      <ClipPropertiesSection
        track={{ ...track, clips: [withTransform] }}
        clip={withTransform}
        onUpdateClip={onUpdateClip}
        onDeleteClip={jest.fn()}
        onDeselectClip={jest.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Deploy now' },
    });

    expect(onUpdateClip).toHaveBeenCalledWith(
      'clip-prim-1',
      expect.objectContaining({
        payload: expect.objectContaining({
          transform: { position: { x: 12, y: 4 } },
        }),
      }),
    );
  });

  it('renders manifest variable controls, edits vars, and resets defaults', () => {
    const { track, clip } = makeClip({ title: 'Initial title' });
    const onUpdateClip = jest.fn();

    render(
      <ClipPropertiesSection
        track={track}
        clip={clip}
        onUpdateClip={onUpdateClip}
        onDeleteClip={jest.fn()}
        onDeselectClip={jest.fn()}
      />,
    );

    expect(screen.getByText('PRIMITIVE')).toBeInTheDocument();
    const titleField = screen.getByLabelText('Title') as HTMLTextAreaElement;
    expect(titleField.value).toBe('Initial title');

    fireEvent.change(titleField, { target: { value: 'Deploy now' } });

    expect(onUpdateClip).toHaveBeenCalledWith(
      'clip-prim-1',
      expect.objectContaining({
        payload: expect.objectContaining({
          primitive: expect.objectContaining({
            vars: expect.objectContaining({ title: 'Deploy now' }),
          }),
        }),
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
    expect(onUpdateClip).toHaveBeenLastCalledWith(
      'clip-prim-1',
      expect.objectContaining({
        payload: expect.objectContaining({
          primitive: expect.objectContaining({
            vars: expect.objectContaining({ title: 'Key action' }),
          }),
        }),
      }),
    );
  });
});
