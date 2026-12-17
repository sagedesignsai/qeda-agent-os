# Showcase Copilot orchestration — implementation handoff

## Goal

Let Showcase Copilot build an editable explainer or infographic end to end:
plan the story, create or reuse Trace/Motion programs, pin those program
versions into a Showcase take, arrange scenes and timeline clips, and finish
with media, voiceover, captions and effects. The result must remain editable in
Trace, Motion and Showcase—not just be an exported video.

## Why this work

Trace and Motion already have capable native authoring systems, but Showcase
Copilot currently edits the Showcase timeline only. A person can import a
saved Trace/Motion project through the UI, but the Copilot cannot author one,
manage a storyboard, pin and place a program, or coordinate those steps. This
work connects the existing systems without replacing their native editors or
making Showcase placements silently change when their source is edited.

## Completed foundation

The current branch is clean at `8702b4b` (`Add reusable Motion program
packages to Studio`), on top of `f7474a6` (`Add reusable Trace program
packages to Studio`).

- **Trace → Showcase** (`f7474a6`): Trace documents can be packaged into
  versioned snapshots on `StudioTake.tracePrograms`, referenced by clips, and
  rendered as deterministic frames. Local image media is inlined during
  packaging; remote URLs remain linked and can be reported as warnings.
- **Motion → Showcase** (`8702b4b`): Motion documents and their assets can be
  packaged into versioned snapshots on `StudioTake.motionPrograms`, referenced
  by clips, and rendered through the renderer's offscreen frame host. Forking
  and source updates preserve pinned-version behavior.
- **Showcase scene model exists**: `src/lib/studio/scenes.ts` provides scene
  creation, projection, ordering, sequence timing and sampling. UI scene edits
  persist both `scenes` and the active scene's projected top-level fields.
- **Reusable authoring surfaces exist**: Trace tools in
  `src/main/tools/trace.ts`; Motion tools in `src/main/tools/motion.ts`.
  Project stores and package helpers exist in `src/main/trace/`,
  `src/main/motion/`, `src/main/trace/showcase-package.ts` and
  `src/main/motion/showcase-package.ts`.
- **Studio Copilot already has Showcase mode**: `mode: 'showcase'` uses the
  multi-track instructions and larger step budget. It has no scene/storyboard,
  program authoring, program packaging, or program-placement tools yet.

## Important invariants

1. A Trace/Motion project remains the native, reusable, editable source.
2. A Showcase take stores each pinned program version once; a clip stores only
   its `{ programId, programVersion }` reference. Do not embed duplicate
   snapshots in newly created clips.
3. Source edits do not update existing Showcase placements implicitly. Updating
   from source or forking is an explicit action.
4. When `take.scenes` exists, edits to the active scene must update both that
   scene and the projected take fields. Keep shared media and program libraries
   at take level.
5. Existing persisted projects and legacy clip snapshots must remain readable.
6. New Studio Copilot tools must be classified in
   `src/main/tools/policies/studio.ts`; capability exhaustiveness tests must
   stay green.

## Implementation plan

### 1. Fix state/persistence composition first

- In `src/main/tools/studio.ts`, pass a cache-aware resolver and
  `persist: saveAndCache` into editing, primitive and procedural-audio tool
  factories instead of the current plain `resolveTake` / `saveStudioTake`
  callbacks. This prevents rapid, sequential orchestration calls from
  overwriting one another with stale take state.
- Add a single scene-aware commit path for orchestration writes. If scenes are
  materialized, patch the active scene with `updateStudioScene`, then derive
  the active projection with `projectStudioScene`; persist both. If there are
  no scenes yet, preserve legacy single-scene behavior.
- Ensure program-library updates survive scene switching and timeline edits;
  `tracePrograms` and `motionPrograms` are take-level, not scene-level.
- Add focused tests proving sequential tool calls preserve each other's edits
  and that scene content and projected fields remain coherent after commits.

### 2. Add Showcase scene/storyboard tools

Add a small Studio-specific tool group (likely alongside
`src/main/tools/studio-editing.ts`) for:

- inspecting scenes and the master sequence;
- adding a scene, renaming it, and reordering scenes;
- selecting the active scene for subsequent composition;
- optionally setting sequence transitions where supported.

Use the pure helpers in `src/lib/studio/scenes.ts`. Keep deletion separate and
approval-gated if added; deleting a scene destroys its contents. Respect scene
duration and sequence semantics rather than assigning scene start times by
hand.

### 3. Give Showcase Copilot reusable program workflows

Provide orchestration tools that create or select native Trace/Motion projects,
author them with the existing domain tools, package/pin a chosen revision, and
place it in a selected Showcase scene. Prefer reusing the existing project
stores, authoring operations and package helpers rather than inventing another
document format.

- Trace authoring can build on `createTraceTools` and its existing
  composition/storyboard/block/recipe/narration tools.
- Motion authoring can build on `createMotionTools` and the Motion project
  store. Its tools need a live document/apply context; do not expose them
  without a persistence path that saves each successful operation and keeps
  the current document/revision fresh.
- Packaging should call the same helpers as the existing IPC/UI workflows:
  `bundleTraceProjectMedia` + `createTraceProgramSnapshot`, and
  `packageMotionProjectForShowcase` + `createMotionProgramSnapshot`.
- Placement should append a missing pinned snapshot to the take library, then
  create an `itemType: 'primitive'` clip on the overlays lane with the native
  `createTraceProgramClipPayload` / `createMotionProgramClipPayload` helper.
  Use Trace's document duration and Motion's
  `motionProgramSnapshotDurationMs`; clamp clip length to at least 100 ms.
- Return the created source project id/revision, pinned program id/version,
  scene/clip ids, placement time and packaging warnings. Surface unresolved
  Trace media and Motion assets rather than implying the package is fully
  portable.
- Do not add paid image/video generation or silently trigger paid services.
  Existing TTS/voiceover workflows may be coordinated only through their
  established approval and asset-import paths.

Choose the smallest tool surface that supports the complete vertical slice.
Avoid blindly spreading every Trace/Motion tool onto Showcase Copilot: check
tool-name collisions, context size, required project context, and policy
coverage. If the existing tools are composed, scope them to an explicit source
project and provide an explicit save/apply context.

### 4. Update agent instructions and safety policy

- Extend `buildStudioInstructions` in
  `src/main/ai/studio-copilot-agent.ts` with a Showcase explainer workflow:
  outline beats → create/select scenes → author reusable programs → package
  and pin → place/sequence → add supporting media/voiceover/captions/effects
  → inspect and verify.
- Tell the agent to inspect the take and available projects first, plan
  multi-step work, reuse existing projects when appropriate, and report
  unresolved media/assets and any checks it could not perform.
- Add every exposed tool to `studioToolPolicies` with `read`,
  `write-local`, or `destructive` as appropriate. Project deletion must be
  destructive; creation, authoring, packaging and timeline edits are local
  writes. Update `agent-capabilities.test.ts` ceilings only if the final
  exposed tool count requires it, in the same change.
- Keep the regular edit mode focused on recording edits; Showcase orchestration
  belongs behind Showcase mode.

### 5. Prove the end-to-end slice

Add tests that exercise the orchestration path with isolated stores or
injected dependencies:

1. Create/author a Trace infographic and a Motion program as saved native
   projects.
2. Package and pin exact revisions, including media/asset diagnostics.
3. Place references in the intended scene and verify clip payload references
   resolve to the take-level snapshots.
4. Make a later source revision and verify the existing Showcase placement
   stays pinned until an explicit update/fork.
5. Verify scene-aware commits, cache-aware sequential writes, and tool-policy
   exhaustiveness.

Run `bunx tsc --noEmit -p tsconfig.json`. For Jest tests, follow `docs/AGENTS.md`:
build first (`bun run build`), then run the targeted Studio/Trace/Motion tests.
Known unrelated failure from the prior work: `studio-primitives-render.test.ts`
has a typography mock failure because `RecordingCanvas2D` lacks `ctx.canvas`.
Do not conflate it with orchestration regressions.

## Suggested delivery sequence

1. Persistence/cache safety and scene-coherence tests.
2. Scene/storyboard tools and tests.
3. Trace program authoring → pinning → placement vertical slice.
4. Motion program authoring → pinning → placement.
5. Showcase prompt, policies, end-to-end tests, typecheck and targeted suite.
6. Commit the orchestration work separately from the already completed Trace
   and Motion package commits.

## Main files to start with

- `src/main/tools/studio.ts` — tool composition, take resolution/cache, writes.
- `src/main/tools/studio-editing.ts` — existing multitrack edit patterns.
- `src/lib/studio/scenes.ts` — scene and sequence helpers.
- `src/main/ai/studio-copilot-agent.ts` — Showcase instructions and mode.
- `src/main/tools/trace.ts`, `src/main/tools/motion.ts` — native authoring tools.
- `src/main/trace/showcase-package.ts`,
  `src/main/motion/showcase-package.ts` — package and asset diagnostics.
- `src/lib/studio/primitives/trace/render.ts`,
  `src/lib/studio/primitives/motion/render.ts` — snapshot/payload helpers.
- `src/main/tools/policies/studio.ts`,
  `src/__tests__/agent-capabilities.test.ts` — tool safety/exhaustiveness.
- `src/__tests__/studio-copilot.test.ts`,
  `src/__tests__/studio-scenes.test.ts` — existing test patterns.

