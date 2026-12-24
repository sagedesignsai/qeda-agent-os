/**
 * lib/builder/modes.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Renderer-safe definitions for Model Builder modes.
 *
 * A mode is a workflow contract, not a prompt preset: it declares the backend
 * it needs, whether it accepts references, what it produces, and the starters
 * the empty state offers. Main-process playbooks and validators live under
 * `main/builder/modes` and key off these ids.
 */

export type BuilderModeId = 'architect' | 'hard-surface';

export type BuilderBackendKind = 'live' | 'headless' | 'either';

export type BuilderOutputKind = 'single-model' | 'collection-set';

export type BuilderModeIcon = 'building-2' | 'box';

export interface BuilderModeStarter {
  label: string;
  prompt: string;
}

export interface BuilderModeDefinition {
  id: BuilderModeId;
  label: string;
  shortLabel: string;
  description: string;
  icon: BuilderModeIcon;
  backend: BuilderBackendKind;
  output: BuilderOutputKind;
  /** Architect mode uses reference images and a matched camera for verification. */
  supportsReferences: boolean;
  /** When true the mode cannot do its job without a live Blender session. */
  requiresLive: boolean;
  starters: BuilderModeStarter[];
}

export const BUILDER_MODES: readonly BuilderModeDefinition[] = [
  {
    id: 'architect',
    label: 'Architect',
    shortLabel: 'Architect',
    description:
      'Build a clean architectural model from reference images: massing, roof, facade, glazing, canopy and signage.',
    icon: 'building-2',
    backend: 'live',
    output: 'collection-set',
    supportsReferences: true,
    requiresLive: true,
    starters: [
      {
        label: 'Main building from reference',
        prompt:
          'Model the main sports complex building from the attached reference. Start with the massing and the curved roof, then the stone volumes, glazing, entrance canopy and signage. Verify each layer from the matched camera.',
      },
      {
        label: 'Match the reference camera',
        prompt:
          'Match the Blender camera to the attached aerial reference so I can compare the model against the photo. Do not export the camera.',
      },
      {
        label: 'Roof and entrance canopy',
        prompt:
          'Build the curved timber roof shell and the sweeping entrance canopy with separate collections, then show me a camera-matched preview.',
      },
      {
        label: 'Audit the building',
        prompt:
          'Audit the current building model: units, dimensions, collections, triangle count, non-manifold geometry, materials and text objects. Report what needs fixing before export.',
      },
    ],
  },
  {
    id: 'hard-surface',
    label: 'Hard Surface',
    shortLabel: 'Hard Surface',
    description:
      'Create a product, prop or mechanical asset with clean hard-surface geometry and PBR materials.',
    icon: 'box',
    backend: 'headless',
    output: 'single-model',
    supportsReferences: false,
    requiresLive: false,
    starters: [
      {
        label: 'Minimalist chair',
        prompt: 'Create a modern minimalist chair with wooden legs',
      },
      {
        label: 'Sci-fi barrel',
        prompt: 'Build a sci-fi barrel with metal rings and a weathered finish',
      },
      {
        label: 'Mechanical prop',
        prompt:
          'Model a compact mechanical prop with bevelled edges, panel lines and a clean PBR material breakdown',
      },
      {
        label: 'Low-poly asset',
        prompt:
          'Create a low-poly game asset with flat-shaded materials and a sensible triangle budget',
      },
    ],
  },
] as const;

export const DEFAULT_BUILDER_MODE: BuilderModeId = 'hard-surface';

export function isBuilderModeId(value: unknown): value is BuilderModeId {
  return value === 'architect' || value === 'hard-surface';
}

export function getBuilderMode(
  id: BuilderModeId | undefined,
): BuilderModeDefinition {
  return (
    BUILDER_MODES.find((mode) => mode.id === id) ??
    BUILDER_MODES.find((mode) => mode.id === DEFAULT_BUILDER_MODE)!
  );
}

/**
 * One persisted conversation per project + mode.
 *
 * Hard Surface deliberately keeps the original id (`model-builder:<project>`)
 * so existing transcripts continue to open after the mode framework lands.
 */
export function modelBuilderSessionId(
  projectId?: string,
  mode: BuilderModeId = DEFAULT_BUILDER_MODE,
): string {
  const base = `model-builder:${projectId ?? 'scratch'}`;
  return mode === DEFAULT_BUILDER_MODE ? base : `${base}:${mode}`;
}

export function builderPackageName(mode: BuilderModeId): string {
  return mode === 'architect' ? 'Architect model' : 'Hard surface model';
}