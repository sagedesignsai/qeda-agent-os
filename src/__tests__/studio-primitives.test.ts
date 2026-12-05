/**
 * __tests__/studio-primitives.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Contract, registry, materialisation and insertion tests for the content
 * primitive system.
 *
 * The built-in pack is validated as a whole: a malformed manifest, duplicate
 * id, or recipe that produces no clips fails here rather than at insert time.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { BUILTIN_PACKS, CORE_PACK } from '../lib/studio/primitives/builtin-pack';
import {
  primitiveVarsHash,
  resolvePrimitiveVars,
  validatePrimitiveManifest,
  type PrimitiveManifest,
  type PrimitivePack,
} from '../lib/studio/primitives/manifest';
import { materializePrimitive } from '../lib/studio/primitives/materialize';
import {
  createPrimitiveRegistry,
  PrimitiveRegistry,
} from '../lib/studio/primitives/registry';
import {
  insertPrimitive,
  planPrimitiveInsertion,
  setPrimitiveVars,
} from '../lib/studio/editing/primitives';
import { addClip } from '../lib/studio/editing/clips';
import { resolveTimelineItemType } from '../lib/studio/timeline/item-type';
import {
  convertProjectToTracks,
  extractClipsFromTracks,
} from '../lib/studio/timeline/convert';
import { createStudioPrimitiveTools } from '../main/tools/studio-primitives';
import { DEFAULT_STUDIO_STYLING, type StudioTake } from '../lib/studio-types';

function emptyTake(overrides: Partial<StudioTake> = {}): StudioTake {
  return {
    id: 'take-1',
    projectId: null,
    title: 'Demo',
    description: null,
    sourceType: 'screen',
    sourceName: null,
    durationMs: 10_000,
    videoPath: '',
    audioPath: null,
    mouseEventsPath: null,
    cuts: [],
    zooms: [],
    captions: [],
    effects: [],
    overlays: [],
    styling: DEFAULT_STUDIO_STYLING,
    socialKit: null,
    createdAt: 0,
    updatedAt: 0,
    tracks: [],
    mediaAssets: [],
    ...overrides,
  };
}

function lowerThird(): PrimitiveManifest {
  const manifest = CORE_PACK.primitives.find((entry) => entry.id.endsWith('/lower-third'));
  if (!manifest) throw new Error('missing lower-third primitive');
  return manifest;
}

function clipsOf(take: StudioTake) {
  return (take.tracks ?? []).flatMap((track) => track.clips);
}

describe('primitive manifest contract', () => {
  it('validates every built-in manifest and keeps ids unique', () => {
    const ids = new Set<string>();
    for (const pack of BUILTIN_PACKS) {
      for (const manifest of pack.primitives) {
        const result = validatePrimitiveManifest(manifest);
        expect(result.success).toBe(true);
        expect(ids.has(manifest.id)).toBe(false);
        ids.add(manifest.id);
      }
    }
    expect(ids.size).toBeGreaterThanOrEqual(25);
  });

  it('gives every built-in primitive selection metadata', () => {
    let nativeCount = 0;
    let codeCount = 0;
    for (const manifest of CORE_PACK.primitives) {
      expect(manifest.useWhen.length).toBeGreaterThan(0);
      expect(manifest.avoidWhen.length).toBeGreaterThan(0);
      expect(['recipe', 'native', 'code']).toContain(manifest.kind);
      expect(manifest.variables.length).toBeGreaterThan(0);
      if (manifest.kind === 'native') nativeCount += 1;
      if (manifest.kind === 'code') codeCount += 1;
    }
    expect(nativeCount).toBeGreaterThanOrEqual(10);
    expect(codeCount).toBeGreaterThanOrEqual(3);
  });

  it('rejects a code primitive that needs the network while rendering', () => {
    const base = lowerThird();
    const result = validatePrimitiveManifest({
      ...base,
      kind: 'code',
      capabilities: { network: true },
      execution: { entry: 'code/entry.js' },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors.join(' ')).toMatch(/network/);
    }
  });

  it('rejects variable defaults that do not match their declared type', () => {
    const base = lowerThird();
    const result = validatePrimitiveManifest({
      ...base,
      variables: base.variables.map((variable) =>
        variable.id === 'position'
          ? { ...variable, default: 'middle' }
          : variable,
      ),
    });
    expect(result.success).toBe(false);
  });

  it('rejects unknown ids and namespaced id violations', () => {
    expect(
      validatePrimitiveManifest({ ...lowerThird(), id: 'lower-third' }).success,
    ).toBe(false);
  });
});

describe('resolvePrimitiveVars', () => {
  it('fills defaults and applies overrides', () => {
    const { vars, unknown, invalid } = resolvePrimitiveVars(lowerThird(), {
      headline: 'Grace Hopper',
      position: 'right',
    });
    expect(vars.headline).toBe('Grace Hopper');
    expect(vars.position).toBe('right');
    expect(vars.subline).toBe('Staff Engineer · Platform');
    expect(unknown).toEqual([]);
    expect(invalid).toEqual([]);
  });

  it('reports unknown variables instead of accepting them', () => {
    const { unknown } = resolvePrimitiveVars(lowerThird(), { nope: 1 });
    expect(unknown).toEqual(['nope']);
  });

  it('reports invalid enum values and clamps numeric ranges', () => {
    const { invalid } = resolvePrimitiveVars(lowerThird(), { position: 'middle' });
    expect(invalid).toHaveLength(1);

    const { vars } = resolvePrimitiveVars(lowerThird(), { durationMs: 9_999_999 });
    expect(vars.durationMs).toBe(600_000);
  });

  it('hashes variable bags deterministically regardless of key order', () => {
    const left = primitiveVarsHash('qeda.core/lower-third', '1.0.0', {
      headline: 'A',
      subline: 'B',
    });
    const right = primitiveVarsHash('qeda.core/lower-third', '1.0.0', {
      subline: 'B',
      headline: 'A',
    });
    expect(left).toBe(right);
  });
});

describe('PrimitiveRegistry', () => {
  const base = lowerThird();

  function pack(id: string, version: string, manifest: PrimitiveManifest): PrimitivePack {
    return { id, name: id, version, primitives: [{ ...manifest, version }] };
  }

  it('resolves the highest version across packs', () => {
    const registry = createPrimitiveRegistry({
      builtin: [pack('core', '1.0.0', base)],
      packs: [pack('extra', '1.2.0', base)],
    });
    expect(registry.get(base.id)?.version).toBe('1.2.0');
    expect(registry.get(base.id, '1.0.0')?.version).toBe('1.0.0');
    expect(registry.get(base.id, '9.9.9')).toBeUndefined();
  });

  it('prefers project-local primitives on a version tie', () => {
    const registry = createPrimitiveRegistry({
      builtin: [pack('core', '1.0.0', base)],
      project: [{ ...base, title: 'Project lower third' }],
    });
    expect(registry.get(base.id)?.title).toBe('Project lower third');
  });

  it('searches across titles, tags and useWhen text', () => {
    const registry = new PrimitiveRegistry({ builtin: BUILTIN_PACKS });
    const results = registry.search('lower third');
    expect(results.some((manifest) => manifest.id.endsWith('/lower-third'))).toBe(
      true,
    );
    expect(registry.list({ category: 'shape' }).every((m) => m.category === 'shape')).toBe(
      true,
    );
    expect(registry.categories().length).toBeGreaterThan(1);
  });

  it('ranks recording-aware suggestions with reasons', () => {
    const registry = new PrimitiveRegistry({ builtin: BUILTIN_PACKS });
    const suggestions = registry.suggest({
      aspectRatio: '16:9',
      hasRecording: true,
      durationMs: 30_000,
      intent: 'chapter title',
    });
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0].score).toBeGreaterThan(0);
    expect(suggestions[0].reasons.length).toBeGreaterThan(0);
  });
});

describe('materializePrimitive', () => {
  it('materializes every built-in recipe primitive into at least one valid clip', () => {
    for (const manifest of CORE_PACK.primitives) {
      if (manifest.kind !== 'recipe') continue;
      const { vars } = resolvePrimitiveVars(manifest);
      const result = materializePrimitive(manifest, vars);
      expect({ id: manifest.id, result }).toMatchObject({
        id: manifest.id,
        result: { success: true },
      });
      if (!result.success) continue;
      expect(result.primitive.items.length).toBeGreaterThan(0);
      for (const item of result.primitive.items) {
        expect(item.name.length).toBeGreaterThan(0);
        expect(item.durationMs).toBeGreaterThan(0);
        expect(item.startMs).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('expands a lower third into editable text and shape clips', () => {
    const manifest = lowerThird();
    const { vars } = resolvePrimitiveVars(manifest, {
      headline: 'Grace Hopper',
      subline: 'Compiler pioneer',
      accent: '#ff5c7a',
      position: 'right',
    });
    const result = materializePrimitive(manifest, vars);
    expect(result.success).toBe(true);
    if (!result.success) return;

    const items = result.primitive.items;
    expect(items).toHaveLength(3);
    expect(items.some((item) => item.trackType === 'overlays')).toBe(true);

    const headline = items.find((item) => item.payload.text === 'Grace Hopper');
    expect(headline).toBeDefined();
    expect(headline?.payload.textStyle?.align).toBe('right');
    expect(headline?.payload.x).toBe(0.9);

    const bar = items.find((item) => item.itemType === 'shape');
    expect(bar?.payload.fill).toBe('#ff5c7a');
  });

  it('builds one clip per step for the step counter', () => {
    const manifest = CORE_PACK.primitives.find((m) => m.id.endsWith('/step-counter'))!;
    const { vars } = resolvePrimitiveVars(manifest, {
      steps: ['Install', 'Configure', 'Ship'],
    });
    const result = materializePrimitive(manifest, vars);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.primitive.items.map((item) => item.payload.text)).toEqual([
      '1 · Install',
      '2 · Configure',
      '3 · Ship',
    ]);
  });

  it('refuses non-recipe primitives', () => {
    const native = validatePrimitiveManifest({
      ...lowerThird(),
      kind: 'native',
      execution: { entry: 'native/lower-third' },
    });
    expect(native.success).toBe(true);
    if (!native.success) return;
    const result = materializePrimitive(native.manifest, {});
    expect(result.success).toBe(false);
  });
});

describe('pinned primitive resolution', () => {
  it('resolves an exact pin, degrades to the newest installed version, and reports missing', () => {
    const registry = createPrimitiveRegistry({ builtin: [CORE_PACK] });
    const base = lowerThird();

    expect(registry.resolvePinned(base.id, base.version)).toMatchObject({
      status: 'exact',
      manifest: { id: base.id, version: base.version },
    });
    expect(registry.resolvePinned(base.id, '9.9.9')).toMatchObject({
      status: 'fallback',
      requestedVersion: '9.9.9',
      manifest: { id: base.id, version: base.version },
    });
    expect(registry.resolvePinned('nope/nope', '1.0.0')).toEqual({
      status: 'missing',
      requestedVersion: '1.0.0',
    });
  });

  it('refuses to edit a clip whose pinned version is no longer installed', () => {
    const native = CORE_PACK.primitives.find((m) => m.kind === 'native')!;
    const inserted = insertPrimitive(emptyTake(), { primitiveId: native.id });
    const clipId = inserted.clipIds![0];

    const newerOnly = createPrimitiveRegistry({
      builtin: [],
      packs: [
        {
          id: 'qeda.core',
          name: 'Test pack',
          version: '2.0.0',
          license: 'MIT',
          primitives: [{ ...native, version: '2.0.0' }],
        },
      ],
    });
    const before = clipsOf(inserted.take)[0].payload;
    const result = setPrimitiveVars(
      inserted.take,
      { clipId, vars: { title: 'Changed' } },
      newerOnly,
    );

    expect(result.error).toMatch(/is not available/);
    expect(clipsOf(result.take)[0].payload).toEqual(before);
  });

  it('reports a clip whose pack is gone entirely as missing and refuses edits', () => {
    const native = CORE_PACK.primitives.find((m) => m.kind === 'native')!;
    const inserted = insertPrimitive(emptyTake(), { primitiveId: native.id });

    const empty = createPrimitiveRegistry({ builtin: [] });
    const result = setPrimitiveVars(
      inserted.take,
      { clipId: inserted.clipIds![0], vars: { title: 'Changed' } },
      empty,
    );
    expect(result.error).toMatch(/not installed/);
  });
});

describe('planPrimitiveInsertion', () => {
  it('plans a native primitive as one primitive clip on the overlays track', () => {
    const native = CORE_PACK.primitives.find((m) => m.kind === 'native')!;
    const plan = planPrimitiveInsertion(native);

    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.clips).toHaveLength(1);
    expect(plan.clips[0]).toMatchObject({
      trackType: 'overlays',
      itemType: 'primitive',
      startMs: 0,
      payload: {
        primitive: { primitiveId: native.id, primitiveVersion: native.version },
      },
    });
  });

  it('rejects unknown variables with the same wording as insertion', () => {
    const native = CORE_PACK.primitives.find((m) => m.kind === 'native')!;
    const plan = planPrimitiveInsertion(native, { nope: 1 });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error).toMatch(/Unknown variable/);
  });
});

describe('insertPrimitive', () => {
  it('inserts a primitive atomically at the requested time', () => {
    const result = insertPrimitive(emptyTake(), {
      primitiveId: lowerThird().id,
      startMs: 1200,
      vars: { headline: 'Chip Huyen' },
    });
    expect(result.error).toBeUndefined();
    expect(result.clipIds).toHaveLength(3);

    const clips = clipsOf(result.take);
    expect(clips).toHaveLength(3);
    expect(clips.every((clip) => clip.startMs === 1200)).toBe(true);
    expect(clips.some((clip) => clip.payload?.text === 'Chip Huyen')).toBe(true);
    expect(clips.every((clip) => clip.durationMs === 4000)).toBe(true);
  });

  it('keeps each clip at its own offset from the insertion point', () => {
    const stepCounter = CORE_PACK.primitives.find((m) => m.id.endsWith('/step-counter'))!;
    const result = insertPrimitive(emptyTake(), {
      primitiveId: stepCounter.id,
      startMs: 1000,
    });
    expect(result.error).toBeUndefined();
    // A recipe's relative timing must survive insertion, otherwise a staggered
    // recipe (one line per step) collapses onto a single frame.
    expect(clipsOf(result.take).map((clip) => clip.startMs)).toEqual([
      1000, 1350, 1700,
    ]);
  });

  it('files every clip on the lane its spec declares', () => {
    const result = insertPrimitive(emptyTake(), { primitiveId: lowerThird().id });
    const laneById = new Map(
      (result.take.tracks ?? []).map((track) => [track.id, track.type]),
    );
    const clips = clipsOf(result.take);
    expect(
      clips
        .filter((clip) => clip.itemType === 'shape')
        .every((clip) => laneById.get(clip.trackId) === 'overlays'),
    ).toBe(true);
    expect(
      clips
        .filter((clip) => clip.itemType === 'text')
        .every((clip) => laneById.get(clip.trackId) === 'captions'),
    ).toBe(true);
  });

  it('rejects unknown variables without touching the take', () => {
    const take = emptyTake();
    const result = insertPrimitive(take, {
      primitiveId: lowerThird().id,
      vars: { headline: 'x', notAVariable: true },
    });
    expect(result.error).toMatch(/Unknown variable/);
    expect(result.take).toBe(take);
    expect(clipsOf(result.take)).toHaveLength(0);
  });

  it('inserts native and code primitives as single primitive clips and rejects unregistered code entries', () => {
    const inserted = insertPrimitive(emptyTake(), {
      primitiveId: 'qeda.core/native-click-ripple',
      startMs: 1500,
      vars: { targetX: 65, radius: 60 },
    });
    expect(inserted.error).toBeUndefined();
    expect(inserted.clipIds).toHaveLength(1);

    const clips = clipsOf(inserted.take);
    expect(clips).toHaveLength(1);
    expect(clips[0].itemType).toBe('primitive');
    expect(clips[0].startMs).toBe(1500);
    expect(clips[0].payload?.primitive?.primitiveId).toBe(
      'qeda.core/native-click-ripple',
    );
    expect(clips[0].payload?.primitive?.vars.targetX).toBe(65);
    expect(clips[0].payload?.primitive?.vars.radius).toBe(60);

    const code = validatePrimitiveManifest({
      ...lowerThird(),
      kind: 'code',
      execution: { entry: 'code/entry.js' },
      capabilities: { network: false },
    });
    expect(code.success).toBe(true);
    if (!code.success) return;

    const registry = new PrimitiveRegistry({
      builtin: [
        {
          id: 'test.pack',
          name: 'Test',
          version: '1.0.0',
          primitives: [code.manifest],
        },
      ],
    });
    const codeResult = insertPrimitive(
      emptyTake(),
      { primitiveId: code.manifest.id },
      registry,
    );
    expect(codeResult.error).toMatch(/No sandboxed source registered/);

    const builtinCode = insertPrimitive(emptyTake(), {
      primitiveId: 'qeda.core/code-aurora',
      startMs: 500,
    });
    expect(builtinCode.error).toBeUndefined();
    expect(builtinCode.clipIds).toHaveLength(1);
    const codeClips = clipsOf(builtinCode.take);
    expect(codeClips[0].itemType).toBe('primitive');
    expect(codeClips[0].payload?.primitive?.primitiveId).toBe(
      'qeda.core/code-aurora',
    );
  });

  it('updates native primitive variables via setPrimitiveVars and rejects unknown keys', () => {
    const inserted = insertPrimitive(emptyTake(), {
      primitiveId: 'qeda.core/native-count-up',
      vars: { end: 50, suffix: '%' },
    });
    const clipId = inserted.clipIds![0];

    const updated = setPrimitiveVars(inserted.take, {
      clipId,
      vars: { end: 99, durationMs: 4200 },
    });
    expect(updated.error).toBeUndefined();
    expect(updated.vars?.end).toBe(99);
    expect(updated.clip?.durationMs).toBe(4200);
    expect(updated.clip?.payload?.primitive?.vars.suffix).toBe('%');

    const bad = setPrimitiveVars(updated.take, {
      clipId,
      vars: { bogusKey: 1 },
    });
    expect(bad.error).toMatch(/Unknown variable/);
  });

  it('round-trips native primitive clips through timeline conversion', () => {
    const inserted = insertPrimitive(emptyTake(), {
      primitiveId: 'qeda.core/native-anchored-callout',
      vars: { title: 'Save' },
    });
    const timelineTracks = convertProjectToTracks(inserted.take)!;
    expect(timelineTracks).not.toBeNull();
    const clip = timelineTracks[0].clips[0];
    expect(
      resolveTimelineItemType('overlays', undefined, clip.payload),
    ).toBe('primitive');
    expect(clip.itemType).toBe('primitive');
    expect(clip.payload?.primitive?.vars.title).toBe('Save');

    const extracted = extractClipsFromTracks(timelineTracks);
    expect(extracted?.tracks[0].clips[0].itemType).toBe('primitive');
    expect(extracted?.tracks[0].clips[0].payload?.primitive?.vars.title).toBe(
      'Save',
    );
  });

  it('fails cleanly for unknown primitive ids', () => {
    const result = insertPrimitive(emptyTake(), { primitiveId: 'nope/nope' });
    expect(result.error).toMatch(/Unknown primitive/);
  });
});

describe('addClip track routing', () => {
  it('honours an explicit trackType over the itemType fallback', () => {
    const result = addClip(emptyTake(), {
      trackType: 'overlays',
      clip: {
        itemType: 'text',
        name: 'Misfiled text',
        startMs: 0,
        durationMs: 1000,
        sourceInMs: 0,
        sourceDurationMs: 1000,
        payload: { text: 'hello' },
      },
    });
    const track = (result.take.tracks ?? []).find(
      (candidate) => candidate.id === result.clip?.trackId,
    );
    expect(track?.type).toBe('overlays');
  });
});

describe('agent primitive tools', () => {
  it('lists, describes and inserts through the composer surface', async () => {
    const take = emptyTake();
    const tools = createStudioPrimitiveTools({
      resolveTake: () => take,
      persist: (next) => next,
      notify: jest.fn(),
    });

    // Tool `execute` is typed as "value | AsyncIterable<value>" by the SDK;
    // these tools return plain values, so narrow at the call site.
    const listed = (await tools.listPrimitives.execute!(
      { query: 'lower third' } as never,
      {} as never,
    )) as { success: boolean; primitives: Array<{ id: string }> };
    expect(listed.success).toBe(true);
    expect(listed.primitives[0].id).toBe(lowerThird().id);

    const described = (await tools.describePrimitive.execute!(
      { id: lowerThird().id } as never,
      {} as never,
    )) as { success: boolean; primitive: { defaults: Record<string, unknown> } };
    expect(described.success).toBe(true);
    expect(described.primitive.defaults.headline).toBe('Ada Lovelace');

    const inserted = (await tools.insertPrimitive.execute!(
      {
        primitiveId: lowerThird().id,
        vars: { headline: 'Ada' },
        startMs: 500,
      } as never,
      {} as never,
    )) as { success: boolean; clipIds: string[] };
    expect(inserted.success).toBe(true);
    expect(inserted.clipIds).toHaveLength(3);

    const suggested = (await tools.suggestPrimitivesForTake.execute!(
      { intent: 'chapter title' } as never,
      {} as never,
    )) as { success: boolean; suggestions: unknown[] };
    expect(suggested.success).toBe(true);
    expect(suggested.suggestions.length).toBeGreaterThan(0);
  });

  it('inserts and updates native primitive variables via setPrimitiveVars tool', async () => {
    let current = emptyTake();
    const tools = createStudioPrimitiveTools({
      resolveTake: () => current,
      persist: (next) => {
        current = next;
        return next;
      },
      notify: jest.fn(),
    });

    const inserted = (await tools.insertPrimitive.execute!(
      {
        primitiveId: 'qeda.core/native-count-up',
        vars: { end: 42 },
      } as never,
      {} as never,
    )) as { success: boolean; clipIds: string[] };
    expect(inserted.success).toBe(true);
    expect(inserted.clipIds).toHaveLength(1);

    const updated = (await tools.setPrimitiveVars.execute!(
      {
        clipId: inserted.clipIds[0],
        vars: { end: 100, label: 'Done' },
      } as never,
      {} as never,
    )) as { success: boolean; vars: Record<string, unknown> };
    expect(updated.success).toBe(true);
    expect(updated.vars.end).toBe(100);
    expect(updated.vars.label).toBe('Done');
  });
});
