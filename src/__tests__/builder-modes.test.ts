import {
  BUILDER_MODES,
  DEFAULT_BUILDER_MODE,
  getBuilderMode,
  isBuilderModeId,
  modelBuilderSessionId,
} from '@/lib/builder/modes';

describe('Model Builder modes', () => {
  it('exposes Architect and Hard Surface', () => {
    expect(BUILDER_MODES.map((mode) => mode.id)).toEqual([
      'architect',
      'hard-surface',
    ]);
    expect(BUILDER_MODES.find((mode) => mode.id === 'architect')?.requiresLive).toBe(
      true,
    );
    expect(BUILDER_MODES.find((mode) => mode.id === 'hard-surface')?.requiresLive).toBe(
      false,
    );
  });

  it('falls back to the default mode', () => {
    expect(getBuilderMode(undefined).id).toBe(DEFAULT_BUILDER_MODE);
  });

  it('validates mode ids', () => {
    expect(isBuilderModeId('architect')).toBe(true);
    expect(isBuilderModeId('hard-surface')).toBe(true);
    expect(isBuilderModeId('scene')).toBe(false);
  });

  it('keeps the legacy hard-surface session id stable', () => {
    expect(modelBuilderSessionId('project-1', 'hard-surface')).toBe(
      'model-builder:project-1',
    );
    expect(modelBuilderSessionId('project-1', 'architect')).toBe(
      'model-builder:project-1:architect',
    );
    expect(modelBuilderSessionId(undefined, 'hard-surface')).toBe(
      'model-builder:scratch',
    );
  });
});