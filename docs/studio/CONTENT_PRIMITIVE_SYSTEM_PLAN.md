# Showcase Studio — Content Primitive System

**Research & Codebase-Backed Implementation Plan**

**Status:** Proposal / foundation plan
**Date:** December 4, 2026
**Scope:** Replace the ad-hoc "content catalogue" with a first-class **primitive content system**: a manifest contract, a registry, three execution tiers (recipe / native / code), pack distribution, an agent composer/author pipeline, and a QA gate — without discarding the existing deterministic renderer.

---

## 1. Executive Summary

### 1.1 Why We're Building This

Showcase Studio started as a **screen-recording system**. The advanced additions — multi-track composition, clip effects, keyframes, camera, captions, device mockups, generative backgrounds, export — have turned it into a genuinely capable editor that can produce **production-grade video**.

But capability is not the same as **content**. CapCut and Canva feel deep because they ship an enormous, curated surface: effects, overlays, transitions, text styles, templates, music, sound effects, stickers. Showcase Studio can render most of those things, yet it exposes a thin catalogue. The result is a paradox: a powerful engine that feels sparse.

The gap is not rendering power. It is four things:

1. **Breadth** — too few looks, transitions, styles, and scenes.
2. **Discoverability** — what exists is scattered across tabs and static arrays, not a searchable shelf.
3. **Editability** — one-off effects are not parameterized, so users cannot refine them.
4. **Selection intelligence** — nothing helps a user (or the agent) choose the right content for a recording.

Competing with CapCut or Canva on **volume** is a licensing-and-marketplace race we would not win: their moat is a catalogue of licensed assets and templates, not their renderer. We should not try to out-stock them.

**Our unfair advantages are different, and they point to a different strategy:**

- A **typed timeline** with a canonical domain model.
- **Deterministic preview/export parity** — the single most important property a serious editor can have.
- A **capture pipeline** that knows about clicks, typing, scrolls, transcript, and UI — content can be derived from the recording, not just decorated onto it.
- An **in-app agent** that can compose and author content.

That means our version of "content" should not be a media library. It should be **generators**: parameterized primitives that the engine renders deterministically, that the inspector can edit, and that the agent can select and compose.

**Thesis:** content = **primitives** (manifest + variables + deterministic render), not files.

**Strategy:** *native by default, generative for the tail, generated once and saved.*

Why now: the hard architectural work is done (see `docs/SHOWCASE_STUDIO_ARCHITECTURAL_INSPECTION.md` and `docs/studio/STUDIO_SHOWCASE_AGENT_ROADMAP.md`). The missing layer is **additive, not a refactor**. Waiting means accumulating more hardcoded one-off content that will be expensive to migrate later.

**What success looks like:**
- A 30-second, production-grade product demo can be assembled in minutes from the shelf.
- At least 80% of on-screen content is parameterized and editable.
- The agent reliably selects and parameterizes primitives for a given recording.
- Preview and export remain pixel-identical.
- Adding content becomes an authoring task, not a coding task.

**What we are deliberately not building:**
- A licensed asset marketplace (wrong moat, wrong cost structure).
- Diffusion/video models inside the render loop (non-deterministic, costly, offline-hostile). Generative models are *source material* for assets, not the content system.
- A second engine as the source of truth (HyperFrames-style HTML would displace the typed timeline and inspector).

### 1.2 What This Plan Delivers

Showcase Studio already has the hard architectural property that CapCut-style tools and most AI video tools do not: a **typed timeline**, **pure time-domain evaluation**, and **preview/export parity**. The missing layer is not another renderer and not a media marketplace. It is a **content contract**.

This plan turns "content" into **primitives**: versioned, manifest-described, parameterized units that can be:

1. **Recipe primitives** — materialize into existing timeline clips (text, shape, effect, overlay) using the current item types. Zero renderer change.
2. **Native primitives** — a new `primitive` timeline item type rendered by a native dispatch in the existing Canvas/WebGL pipeline.
3. **Code primitives** — sandboxed HTML/Canvas/WebGL compositions, HyperFrames-style, for the long tail (shaders, 3D, bespoke motion).

The AI never renders freeform code during export. It **composes** existing primitives with parameters most of the time, and **authors** new primitives offline, which pass a QA gate before they enter a pack.

**Core principle:** *native by default, generative for the tail, generated once and saved.*

---

## 2. Research Findings

### 2.1 HyperFrames — generative composition over a primitive shelf

Observed in `/data/projects/clean-room/hyperframes`:

- A video is **HTML/CSS/JS with a paused, seekable timeline**, rendered deterministically frame-by-frame in headless Chromium.
- Content is a registry of ~210 **blocks** (`registry/blocks/*`). Each block is a self-contained composition plus a `registry-item.json` manifest containing:
  - `name`, `type`, `title`, `description`
  - `dimensions`, `duration`
  - `tags`
  - `variables[]` — typed variables with defaults
  - `files[]` — composition + assets with install targets
- The real IP is `registry/components/CATALOG.md`: a curated shelf of ~21 **hero primitives**, each documented with `use_when`, `avoid_when`, `pairs_with`, and variable semantics.
- The agent selects and mounts primitives, passes variables, and composes HTML only when nothing on the shelf fits.

**What to borrow:**
- Manifest + typed variables as the content contract.
- `useWhen` / `avoidWhen` / `pairsWith` as first-class selection metadata (this is what makes an agent choose well).
- Deterministic render rules: static duration, seek-only, no wall-clock time, no unseeded randomness, no network during render.
- A structural lint/QA vocabulary for generated content.

**What not to adopt wholesale:**
- HTML as the source of truth. That would replace the typed timeline, the inspector, and the recording-aware data model. Code primitives should be an escape hatch, not the substrate.

### 2.2 code-cartoon — generative style/engine per video

Observed in `/data/projects/clean-room/code-cartoon`:

- One skill plus a hand-built drawing engine (`engine/sketch.js`) with a real API: pens, hatching, geometry, morph, cameras, scenes, cues.
- Content is **style DNA** (`references/styles.md`) plus templates — not assets. The AI writes `scene.js`.
- `cues.js` is the single timing source shared by picture **and** synthesized audio, so they cannot drift.
- QA is a first-class loop: contact sheets, zoom crops, jump/twitch detectors, render checks.
- Audio is generated procedurally (17 SFX, music moods, narration, ducking, −15 LUFS normalization), which removes licensing from the critical path.

**What to borrow:**
- Style DNA as data (`styles` / `looks` packs), not hardcoded per-primitive.
- QA harness: contact sheets, frame-diff determinism, jump/twitch detection.
- Procedural audio as a content vertical.
- The idea that a single timing source drives both picture and sound.

### 2.3 The synthesis

| Layer | HyperFrames | code-cartoon | This plan |
|---|---|---|---|
| Unit of content | Block + variables | Whole scene code | **Primitive + variables** |
| Execution | HTML in Chromium | Canvas/Three.js code | **Recipe → Native → Code** |
| Editability | Variables → UI | Agent/code only | **Variables → inspector** |
| Curation | `CATALOG.md` metadata | Style DNA docs | **Registry metadata** |
| QA | Lint + runtime checks | Frame inspection | **Lint + determinism + visual QA** |
| Audio | Media assets | Procedural synthesis | **Procedural pack (phase 8)** |

---

## 3. Codebase Audit (grounded)

### 3.1 What exists and is reusable

| Concern | Location | Notes |
|---|---|---|
| Domain types | `src/lib/studio/types.ts` | `StudioTake`, `StudioTrack`, `TimelineClip`, `StudioClipPayload` (flat optional bag), `TimelineItemType`, `PayloadTypeMap`, `ClipEffect`, `StudioKeyframe`, `StudioMediaAsset`. |
| Timeline evaluation | `src/lib/studio/timeline/evaluate.ts` | Pure `timeMs → active clips`; the single frame contract. |
| Projection / round-trip | `src/lib/studio/timeline/convert.ts` | Take arrays ↔ clips; `resolveTimelineItemType` disambiguation. |
| Item type resolution | `src/lib/studio/timeline/item-type.ts` | Central place to extend for a new item type. |
| Frame compositing | `src/lib/studio/render/compose.ts` | `drawStudioFrame`, `drawMultiTrackClips`, `drawTimelineShapes`; ordered paint pipeline. |
| Effects | `src/lib/studio/render/effects.ts`, `effects/catalog.ts`, `effects/params.ts` | 8 effect types, parameter schemas, Canvas + WebGL backends, deterministic PRNG. |
| Overlays | `src/lib/studio/render/overlays.ts` | Arbitrary image/video with transform, blend, keyframes, animations. |
| Backgrounds | `src/lib/studio/render/backgrounds/*` | 7 generative styles, 23 presets, palettes, audio-reactive hooks. |
| Text / captions | `src/lib/studio/animation-presets.ts`, `captions/presets.ts` | 15 motion presets, 3 caption styles, text animator modes. |
| Editing API (pure) | `src/lib/studio/editing/*` | `editing/index.ts` exposes track/clip/effect/media/composition mutators returning new takes. |
| Agent tools | `src/main/tools/studio-editing.ts` | Tool registration pattern (zod input → editing layer → persist). |
| Persistence | `src/main/db/schema.ts`, `db/studio-store.ts`, `db/studio-compositions.ts` | `studio_takes`, `studio_compositions`, assets, templates; JSON columns for arrays. |
| IPC | `src/main/ipc/handlers/studio*.ts` | Transport pattern to copy for new endpoints. |
| UI content dock | `src/components/studio/content/*` | `StudioContentPanel`, `ContentCardItem`, five tabs driven by static arrays. |
| Inspector | `src/components/studio/inspector/*` | Section-based inspector, field primitives, effect dialogs, keyframe UI. |
| Addon registry | `src/components/studio/addons/StudioAddonRegistry.ts` | Precedent for a typed registry of injectable features with `canRun` + dialog. |
| Presets | `src/lib/studio/showcase-presets.ts` | Zod-validated showcase preset schema and 38 presets. |
| Tests | `src/__tests__/studio-*.test.ts(x)` | ~46 suites including render, editing core, doc, presets, content panel, composition DB. |

### 3.2 Gaps

1. **No content contract.** Content lives in static arrays across tabs/presets with no shared identity, version, variable schema, or selection metadata.
2. **No primitive item type.** New visual units must be shoehorned into `text` / `shape` / `effect` / `overlay`.
3. **No registry.** No lookup by id/category/tag/`useWhen`, no pack installation, no version pinning.
4. **No generic variable editor.** The inspector is hand-built per feature.
5. **No generated-content lifecycle.** AI has editing tools but no "author a primitive, validate, QA, save" path.
6. **No code-clip sandbox.** No second execution class for the long tail.
7. **No content metrics.** Cannot measure "parameterized vs opaque" coverage.
8. **No procedural audio library.** SFX tab exists but is not a versioned pack.

### 3.3 Constraints

- **Electron desktop app**, offline-first expected; packs must be cacheable and bundle-size-aware.
- **Deterministic export** is a load-bearing property; every new execution path must obey it.
- **TypeScript strict**, `@/*` path alias, Jest with jsdom; tests live in `src/__tests__`.
- **Flat payload bag** (`StudioClipPayload`) is intentional for JSON round-trips; new data should stay additive and optional.
- **No React requirement in the renderer** — rendering is Canvas/WebGL and must remain usable outside React.

---

## 4. Target Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        PRIMITIVE REGISTRY                            │
│  sources: builtin → installed packs → project-local generated       │
│  index: id, category, tags, useWhen, pairsWith, aspect              │
│                                                                      │
│  PrimitiveManifest ──► variables[] ──► generic inspector             │
│                   └──► execution ──┬─ recipe  → existing clips       │
│                                    ├─ native  → render dispatch      │
│                                    └─ code    → sandboxed runtime    │
└───────────────┬─────────────────────────────────────────────────────┘
                │
   ┌────────────┴────────────┐
   │  CONTENT DOCK (UI)      │      AGENT LAYER
   │  browse / search /      │      Composer: pick + parameterize
   │  preview / insert       │      Author:   draft + validate + QA
   └────────────┬────────────┘      Critic:   determinism + visual QA
                │
        ┌───────┴────────┐
        │  TIMELINE      │  primitive clip = { primitiveId, version, vars }
        │  evaluate()    │
        └───────┬────────┘
                │
        ┌───────┴────────────┐
        │  RENDER            │  preview === export
        │  native dispatch   │
        │  recipe expansion  │
        │  code capture      │
        └────────────────────┘
```

### 4.1 The primitive manifest (the contract)

Proposed TypeScript shape (illustrative, to live in `src/lib/studio/primitives/manifest.ts`):

```ts
export type PrimitiveKind = 'recipe' | 'native' | 'code';
export type PrimitiveCategory =
  | 'product-demo' | 'typography' | 'transition' | 'effect'
  | 'background' | 'data' | 'audio' | 'template' | 'shape' | 'motion';

export type PrimitiveVariableType =
  | 'string' | 'text' | 'number' | 'percent' | 'boolean'
  | 'enum' | 'color' | 'asset' | 'time' | 'rect' | 'list';

export interface PrimitiveVariable {
  id: string;
  label: string;
  type: PrimitiveVariableType;
  default: unknown;
  group?: string;
  min?: number; max?: number; step?: number;
  options?: Array<{ value: string; label: string }>;
  description?: string;
}

export interface PrimitiveManifest {
  schemaVersion: 1;
  id: string;                 // namespaced, e.g. "qeda.demo/browser-stage"
  version: string;            // semver
  kind: PrimitiveKind;
  category: PrimitiveCategory;
  title: string;
  description: string;
  tags: string[];
  durationMs: number;         // default on-timeline length
  aspects?: Array<'16:9' | '9:16' | '1:1' | '4:3'>;
  variables: PrimitiveVariable[];
  useWhen: string;
  avoidWhen: string;
  pairsWith?: string[];
  capabilities: {
    media?: boolean;          // consumes a media asset
    audio?: boolean;
    network?: boolean;        // must be false for code primitives at render
    recordingAware?: boolean; // consumes capture events / transcript
  };
  execution: {
    entry: string;            // native module id or code entry file
    files?: string[];         // code primitives: vendored assets
  };
  preview: {
    thumbnail?: string;       // relative path
    animated?: string;        // webm/gif
    posterFrameMs?: number;
  };
  license?: string;
  author?: string;
}
```

**Hard rules:**
- Every primitive has typed variables with defaults.
- Every primitive is deterministic: `render(t, vars)` is a pure function of time + variables + provided assets.
- No network, wall-clock time, or unseeded randomness during render.
- Unknown variables are rejected; missing variables fall back to defaults.
- Manifests are validated with Zod (the codebase already uses Zod in `showcase-presets.ts`).

### 4.2 Execution tiers

#### Tier 1 — Recipe primitives (no renderer change)

A recipe expands into one or more existing clips at insertion time. Examples: lower third (text + shape), chapter card (text + background), CTA close (text + shape), step counter (shape + text), text style, effect look pack.

- **Pros:** ships fastest; fully editable with existing inspector; no new render path; no determinism risk.
- **Cons:** loses the "one primitive" identity; a later edit to the recipe is not inherited. Acceptable for v1.
- **Implementation:** `materializePrimitive(manifest, vars) → TimelineClip[]`, reusing `editing/clips.ts` and `editing/effects.ts`.

#### Tier 2 — Native primitives (new item type + dispatch)

A native primitive is a single clip with `payload.primitive = { id, version, vars }`, rendered by a dispatch table.

- Add `'primitive'` to `TimelineItemType` and `PayloadTypeMap`.
- Add `PrimitiveClipPayload { primitiveId: string; primitiveVersion: string; vars: Record<string, unknown> }`.
- Evaluate it like any other clip; dispatch in `compose.ts` after the existing video/overlay passes and before effects (exact slot decided per primitive via a `layer` field).
- Native implementations live in `src/lib/studio/primitives/native/<id>.ts` with a stable `render(ctx, api)` signature.
- **Pros:** one clip, clean identity, inspector edits variables, preview/export parity.
- **Cons:** each primitive is real render code; needs golden tests.

Initial native set: browser/app stage, cursor emphasis, click ripple, zoom-to-region, anchored callout, focus dim, count-up, chart, step counter.

#### Tier 3 — Code primitives (sandboxed, long tail)

A code primitive is HTML/Canvas/WebGL with a seek contract, captured frame-by-frame.

- Runtime: hidden Electron `BrowserWindow` (offscreen) or a sandboxed `<webview>`/iframe for preview; `capturePage`/`beginFrame` for export.
- Contract: static duration, `seek(t)` only, no network, no `Date.now`, no unseeded random, vendored assets.
- **Pros:** arbitrary motion/3D/shaders; matches HyperFrames' model.
- **Cons:** second runtime, sandbox/security, capture latency, frame determinism to prove.
- **Decision:** defer to a later phase; ship the manifest, registry, and UI first so code primitives slot in without redesign.

### 4.3 Registry

`src/lib/studio/primitives/registry.ts`

- Holds sources: `builtin` (compiled), `pack` (installed on disk), `project` (generated, project-local).
- Precedence: project → pack → builtin, with explicit version resolution.
- APIs: `listPrimitives(filter)`, `getPrimitive(id, version?)`, `searchPrimitives(query)`, `suggestPrimitives(context)`, `validateManifest(raw)`.
- Indexes by `category`, `tags`, `useWhen`, `aspects`, `capabilities`.
- A `PrimitiveSelectionContext` carries: aspect ratio, duration, has-recording, has-audio, transcript topics, detected UI events, brand tokens.

### 4.4 Pack format

```
userData/studio/packs/<packId>/
  pack.json                 # id, name, version, author, license, primitives[], assets[]
  primitives/<id>.json      # manifests
  native/<id>.js            # only for code primitives (sandboxed)
  assets/                   # fonts, textures, Lottie, etc.
  previews/                 # thumbnails, webm/gif
```

- Built-in packs ship in the app resources and are read-only.
- Installed packs are versioned and can be enabled/disabled.
- Projects pin `{ packId, version }` so reopening is reproducible.
- Pack install is explicit (user action or agent suggestion), never implicit during render.
- Signature/integrity optional in v1; license metadata mandatory.

### 4.5 UI integration

**Content dock**
- Add a `Primitives` tab (or a unified "Content" tab with categories) to `StudioContentPanel`.
- Cards show preview, category badge, duration, and `useWhen` tooltip.
- Click `+` inserts at playhead; drag inserts at drop position. Reuse `ContentCardItem` and `ContentItemPayload`.
- Search + category filter + "recommended for this recording" section.

**Inspector**
- `PrimitiveInspectorSection` renders `variables[]` generically: string, text, number/percent with scrub, boolean, enum select, color field, asset picker, rect picker, list editor.
- Changes write to `payload.primitive.vars` and trigger the existing undo/redo snapshot.
- A "Convert to editable clips" action for recipe primitives (flatten).

**Preview**
- Thumbnail generation: render one frame at `posterFrameMs` through the existing `frame-renderer`.
- Optional animated preview: short WebM via the export path, cached by manifest hash.

### 4.6 Agent integration

Follow the existing `src/main/tools/studio-editing.ts` pattern: zod input → pure editing op → persist → return state.

**Composer tools**
- `listPrimitives({ query?, category?, tags?, aspect? })`
- `describePrimitive({ id, version? })` → manifest + variables + examples
- `insertPrimitive({ primitiveId, version?, vars, trackId?, startMs? })`
- `setPrimitiveVars({ clipId, vars })`
- `suggestPrimitivesForTake({ takeId, intent })` — uses recording events/transcript

**Author tools (offline, gated)**
- `createPrimitiveDraft({ spec })` → manifest + skeleton
- `validatePrimitive({ draftId })` → schema + determinism + forbidden-API lint
- `previewPrimitive({ draftId, atMs[] })` → contact sheet
- `savePrimitiveToPack({ draftId, packId })` — only after QA passes

**Critic tools**
- `renderPrimitiveQA({ primitiveId, atMs[] })` → contact sheet, frame-diff, jump/twitch report
- `comparePreviewExport({ projectId })` → parity check

**Guardrails**
- The composer may only use registered primitives.
- The author may only write to a scratch draft; promotion requires QA.
- No tool may trigger network during render.

### 4.7 Persistence

- Primitive clip data lives inside `StudioClipPayload` (additive, optional), so take JSON round-trips unchanged.
- Add optional `primitivePacks?: Array<{ id: string; version: string }>` to `StudioTake` / composition documents for reproducibility.
- Installed packs: filesystem + a small SQLite table (`studio_primitive_packs`) for id, version, enabled, installed_at, source. Follow the `schema_migrations` pattern in `src/main/db/schema.ts`.
- Preview cache: content-addressed by manifest hash, stored under `userData/studio/cache/primitives`.
- No new normalized child tables for primitive variables — payload JSON is consistent with the existing design.

### 4.8 QA and security gate

**Structural**
- Manifest schema valid.
- Variables have defaults and valid ranges.
- `capabilities.network === false` for code primitives at render.

**Determinism**
- Render the same frame twice → pixel hash identical.
- Render via preview and export paths → identical hash.
- Scan generated code for `Date.now`, `performance.now`, `Math.random`, `fetch`, `XMLHttpRequest`, dynamic `eval` (policy: deny or require seeded wrappers).

**Visual**
- Contact sheet at 0/25/50/75/100%.
- Jump detector (frame delta threshold), twitch detector (high-frequency micro-motion), blank-frame detection.
- Contrast/safe-area checks for text primitives.

**Sandbox**
- Code primitives run with `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`.
- Block all network via session `webRequest` during render.
- No filesystem access beyond the pack's vendored assets.
- Timeout + frame budget per primitive.

### 4.9 Render pipeline integration (preview, display list, export)

The earlier sections cite the pipeline; this section makes the integration explicit, because it is the highest-risk part of the plan.

**Actual topology**

```
StudioCanvas (rAF preview) ─┐
                            ├─► renderStudioFrame(ctx, input)
export-renderer (seek loop) ┘            │
                                         ├─► legacy: drawStudioFrame (compose.ts)        [default]
                                         └─► display list: buildFrameProgram → rasterize2D [flag]
```

- `render/frame-renderer.ts` is the single entry point; both preview (`StudioCanvas.tsx`) and export (`export-renderer.ts`) call it.
- Two backends coexist today: the fused `compose.ts` path (default) and the flag-gated Tier 2.5 display-list path (`display-list-flag.ts`), with golden-frame parity tests.

**Decision: primitives are display-list-first, with one implementation.**

- Add `PrimitiveDrawOp` to `display-list.ts`.
- Build it in `program.ts` (`buildPrimitiveOps`) — pure, no canvas.
- Execute it in `rasterize-2d.ts` (`case 'primitive'`).
- Do **not** write a second renderer in `compose.ts`. For projects containing primitives, enable the display-list renderer automatically (or require the flag and guard insertion). This prevents the two backends from drifting — already the project's top structural risk.
- The future `rasterize-webgl.ts` must cover primitive ops or explicitly refuse projects that use them.

**Split the primitive API to match the builder/rasterizer boundary.**

The earlier `render(ctx, t, vars)` shape is too coarse. A native primitive is two halves:

- `layout({ frame, timeMs, vars, assetDims, space }) → PrimitiveDrawOp` — **pure**; resolves geometry, matrices, keyframes, transitions, clipping, blend, filter.
- `paint(ctx, op, assets) → void` — **impure**; draws using the already-resolved op.

This mirrors how text/media/effects already work, keeps `buildFrameProgram` pure, and makes golden-frame tests meaningful.

**Coordinate spaces and the two cameras.**

- `input.camera` crops the source inside the window; `input.canvasCamera` is a global transform applied by `renderStudioFrame` around the entire frame body.
- Existing text/shapes live inside the window and therefore scale with `canvasCamera`.
- Each primitive declares `space: 'content' | 'screen'`:
  - `content` — background, browser stage, charts: scales with the composition.
  - `screen` — cursor, click ripple, anchored callout, safe-area overlay: must stay legible during zoom; draw outside the canvas-camera transform or inverse-compensate.
- Anchored callouts take anchor rects in content-normalized coordinates and need an explicit compensation rule, or they will drift under zoom.

**Asset readiness.**

- The builder receives only dimensions; the rasterizer receives elements (`clipAssets`, `clipInstances`, `overlayAssets`).
- Add `primitiveAssets` (fonts, images, Lottie, textures, video) to both registries and a preload step before the first frame in preview and export.
- Export must await `document.fonts.ready` and asset decode; otherwise text/asset primitives flicker or export a wrong first frame.
- Media-referencing primitives must use the existing per-clip seek loop in `export-renderer.ts`; they must not own unregistered video elements.

**Both export paths, plus the HTML target.**

- `renderComposedStudioVideo` (takes/scenes) seeks per frame, evaluates the timeline, and calls `renderStudioFrame` — primitives inherit this.
- `renderStudioCompositionVideo` (legacy composition documents) uses a separate layer model. Scope decision: v1 primitives on takes only; compositions later.
- `compile.ts` (StudioDoc → self-contained HTML) is a third, deterministic render target. If primitives must appear there, they need an HTML emitter; otherwise scope it out explicitly.

**Paint order.**

Current display-list order: background → video/image (bottom track first) + clip effects → overlays + effects → shapes → global effects → window chrome → unclipped text → intro/outro cards.

Primitives need explicit slots:

- `background` — before media (stage backdrop).
- `content` — with media, in track order.
- `overlay` — after media, before chrome (callouts, cursor).
- `foreground` — after chrome/text, screen space (safe-area, persistent UI).

Add tests that assert the order.

**Determinism, caching, budget.**

- Use `render/prng.ts` only; never `Math.random()`.
- Cache static sub-layers by `(primitiveId, version, varsHash, width, height)`; invalidate on variable change.
- Per-primitive frame budget; degrade to a poster/simplified form rather than dropping frames.
- Reuse `acquireScratchLayer` for GL-backed primitives.
- The evaluator buckets by `TrackType`, not `itemType`; a primitive on an `overlays`/`effects` track lands in that bucket. A dedicated track type later must change `TRACK_TYPES`, `EditorTimelineFrame`, `trackPaintOrder`, the UI, converter, and DB together.

**Parity tests (must be in CI).**

- Legacy vs display-list golden hash for every native primitive (while both paths exist).
- Preview vs export hash.
- Canvas 2D vs WebGL rasterizer hash (once WebGL lands).
- Code primitives: preview (iframe) vs export (offscreen) hash.

---

## 5. Phased Implementation Plan

Each phase is independently shippable and ends with tests + docs. "Files" are the expected touch points, not an exhaustive diff.

### Phase 0 — Contract & decisions (foundation)

**Goal:** lock the primitive contract before writing content.

Tasks:
1. Write ADR: primitive tiers, registry precedence, pack format, code-primitive deferral.
2. Define `manifest.ts` types + Zod schema.
3. Define `PrimitiveRenderApi` (time, vars, frame, assets, canvas camera, brand tokens).
4. Define naming/versioning rules and the built-in pack id (e.g. `qeda.core`).
5. Decide track strategy: primitives on existing `overlays`/`effects` tracks for v1, with a dedicated `content` track type considered in phase 4.
6. Define QA thresholds and the "parameterized coverage" metric.

Files: `src/lib/studio/primitives/*` (new), `docs/studio/adr/*`.

Acceptance:
- Manifest schema validates sample manifests.
- ADR approved; no ambiguous ownership between recipe/native/code.

### Phase 1 — Registry + built-in pack + migration of existing content

**Goal:** one shelf, all current content addressable.

Tasks:
1. Implement registry with builtin/pack/project sources, filtering, search, version resolution.
2. Create built-in pack manifests for:
   - 8 effect types + LUT/look presets (`effects/catalog.ts`, `gl-scopes.ts`).
   - 23 background presets (`render/backgrounds/presets.ts`).
   - 15 animation presets (`animation-presets.ts`).
   - 5 GL transitions (`gl-transitions.ts`).
   - 3 caption presets (`captions/presets.ts`).
   - Text presets (`StudioTextTab.tsx`) → text-style manifests.
   - Device mockups (`addons/device-mockup/presets.ts`) → stage manifests.
   - Shape generators (`shapes/presets.ts`) → shape manifests.
3. Add `useWhen` / `avoidWhen` / `pairsWith` for every manifest (curation pass).
4. Keep existing tabs working; drive them from the registry behind a feature flag.
5. Unit tests: registry precedence, manifest validation, search, migration parity.

Files: `src/lib/studio/primitives/registry.ts`, `manifest.ts`, `builtin/*`, `src/components/studio/content/tabs/*` (read-only switch).

Acceptance:
- All existing content appears in the registry.
- Existing UI behaves identically with the registry as source.
- No render changes.

### Phase 2 — Content dock + generic inspector + insertion

**Goal:** users and agents can browse, insert, and edit primitives.

Tasks:
1. Add `Primitives` tab (or unified Content tab) with categories, search, previews.
2. Implement `insertPrimitive` for recipe primitives (materialize → clips).
3. Implement `PrimitiveInspectorSection` driven by `variables[]`.
4. Wire undo/redo + persistence through the existing `useStudio` content patch path.
5. Thumbnail generation + cache.
6. Tests: insertion, variable editing, persistence round-trip, content panel UI.

Files: `src/components/studio/content/*`, `src/components/studio/inspector/sections/*`, `src/lib/studio/editing/primitives.ts`, `src/hooks/use-studio.ts`.

Acceptance:
- Insert a lower third, edit its text/color in the inspector, undo, reload — state intact.
- Recipe primitives flatten to normal clips and remain editable.

### Phase 3 — Recipe primitive content (fast perceived value)

**Goal:** the showcase shelf, using existing render capabilities.

Primitives: chapter card, lower third, CTA close, logo close, step counter, callout card, feature spotlight, stat/count-up (text+shape version), before/after wipe recipe, text-style packs, effect look packs, transition packs, background moods.

Tasks:
1. Author manifests + materializers.
2. Preview thumbnails.
3. `useWhen` curation and `pairsWith` graph.
4. Integration tests for each materializer.
5. Documentation page for the shelf.

Acceptance:
- ≥ 25 recipe primitives.
- A 30-second demo can be assembled entirely from the shelf.

### Phase 4 — Native primitive item type + renderer dispatch

**Goal:** single-clip primitives with real render code.

Tasks:
1. Add `'primitive'` to `TimelineItemType`, `PayloadTypeMap`, `StudioClipPayload` (optional `primitive` field), and `resolveTimelineItemType`.
2. Add evaluation support; decide bucket routing (reuse `overlays`/`effects` tracks for v1).
3. **Display-list first:** add `PrimitiveDrawOp` to `display-list.ts`, `buildPrimitiveOps` to `program.ts`, and `case 'primitive'` to `rasterize-2d.ts`. Do not duplicate the renderer in `compose.ts`; auto-enable the display-list path for projects containing primitives (Phase 0 decision).
4. Implement the `layout` (pure) / `paint` (impure) split and the `space: 'content' | 'screen'` declaration.
5. Add `primitiveAssets` + preload to preview and export; await fonts/assets before frame 0.
6. Implement native primitives:
   - Browser/app stage (generalize device mockup).
   - Cursor emphasis.
   - Click ripple.
   - Zoom-to-region (compose with existing camera).
   - Anchored callout (anchors to normalized rects, zoom-compensated).
   - Focus dim.
   - Count-up / stat.
   - Chart (bars/line/donut/progress).
   - Step counter (native version).
7. Golden-frame tests: deterministic hash at fixed `t`, plus legacy-vs-display-list parity while both exist.
8. Preview/export parity test, including seeked video elements and loaded fonts.
9. Frame-budget + static-layer cache tests.

Files: `src/lib/studio/types.ts`, `timeline/item-type.ts`, `render/display-list.ts`, `render/program.ts`, `render/rasterize-2d.ts`, `render/frame-renderer.ts`, `render/export-renderer.ts`, `components/studio/StudioCanvas.tsx`, `primitives/native/*`, `src/__tests__/studio-primitives-render.test.ts`.

Acceptance:
- Native primitive clips render identically in preview and export on both backends.
- `content`/`screen` space behaves correctly under canvas-camera zoom.
- Primitives inherit per-clip video seeking and await fonts/assets.
- Inspector edits update render deterministically.
- Ripple/layers/keyframes still work.

### Phase 5 — Recording-aware composer

**Goal:** the moat — content generated from the capture, not decoration.

Tasks:
1. Define `RecordingSignals` (clicks, typing bursts, scrolls, transcript topics, idle gaps, detected UI rects).
2. `suggestPrimitivesForTake` ranks primitives by signals + `useWhen`.
3. Auto-compose recipes: zoom-to-click, focus dim, callouts, chaptering, dead-air trims.
4. Agent tools: `analyzeTake`, `suggestPrimitives`, `applySuggestion`.
5. Tests with fixture takes.

Files: `src/main/tools/studio-primitives.ts` (or extend `studio-editing.ts`), `src/lib/studio/primitives/suggest.ts`, `src/main/ai/*`.

Acceptance:
- A recorded take yields ranked suggestions with reasons.
- Accepting a suggestion inserts editable primitives at the right times.

### Phase 6 — Packs, author tool, QA gate

**Goal:** content can be authored and distributed, safely.

Tasks:
1. Pack installer (local file / folder first), enable/disable, version pinning.
2. SQLite table + migrations for installed packs.
3. Author pipeline: draft → validate → preview contact sheet → QA → save to pack.
4. Determinism + forbidden-API lint.
5. Pack browser UI (read-only list, license, version).
6. Tests: install/enable/disable, version pin, QA rejects bad primitives.

Files: `src/main/studio-primitive-packs.ts`, `src/main/db/schema.ts`, `src/main/ipc/handlers/studio-primitives.ts`, `src/lib/studio/primitives/qa.ts`.

Acceptance:
- Install a sample pack, insert its primitive, reload project, still resolves.
- A primitive with `Math.random` fails QA with a clear reason.

### Phase 7 — Code primitive runtime (long tail)

**Goal:** arbitrary motion/3D/shaders without destabilizing the native path.

Tasks:
1. Sandboxed runtime (hidden BrowserWindow / offscreen).
2. Seek contract + frame capture.
3. CSP + network block + asset vendoring.
4. Preview path (iframe) and export path (offscreen) parity.
5. First code primitives: 3D device turntable, particle intro, shader background, code-diff reveal, kinetic type.
6. Timeout/frame-budget guard.
7. Tests: determinism, sandbox denies network, parity.

Acceptance:
- A code primitive renders identically in preview and export.
- Forbidden APIs are blocked, not just linted.

### Phase 8 — Procedural audio pack

**Goal:** remove audio licensing from the critical path.

Tasks:
1. Define audio primitive manifests (SFX, music moods) with the same contract.
2. Offline synthesis (Web Audio/OfflineAudioContext) or pre-rendered deterministic WAVs.
3. Music ducking + −15 LUFS normalization.
4. Agent tools for cueing SFX to timeline events.
5. Tests: deterministic output hash, loudness target.

Acceptance:
- A demo can be scored and SFX-cued without external assets.

### Phase 9 — Hardening, metrics, docs

Tasks:
1. Coverage metric: share of on-screen content that is parameterized/editable.
2. Performance budget per primitive.
3. Docs: authoring guide, pack spec, QA checklist.
4. Deprecate static content arrays.
5. Telemetry (local, opt-in) for primitive usage and failure rates.

Acceptance:
- Registry is the single source of truth.
- Docs cover authoring a primitive end-to-end.

---

## 6. Content Inventory & Potential Catalogue

### 6.1 Existing Content (Migration Map)

Everything already built becomes addressable through the registry. This is the "do not lose what we have" list.

| Existing content | Source | Primitive kind | Phase |
|---|---|---|---|
| Spotlight, neon-glow, vignette, film-grain, scanlines, color-grade, chroma-key, motion-blur | `effects/catalog.ts` | effect / effect-preset | 1 |
| LUT presets | `render/gl-scopes.ts` | effect-preset | 1 |
| 23 background presets, 7 styles | `render/backgrounds/presets.ts` | background-preset | 1 |
| 15 animation presets | `animation-presets.ts` | motion-preset | 1 |
| 5 GL transitions | `render/gl-transitions.ts` | transition | 1 |
| 3 caption styles | `captions/presets.ts` | caption-style | 1 |
| Text presets | `StudioTextTab.tsx` | text-style | 1 |
| Device mockups | `addons/device-mockup/presets.ts` | stage (recipe → native) | 1/4 |
| Shape generators | `shapes/presets.ts` | shape | 1 |
| Showcase presets (38) | `showcase-presets.ts` | template | 3 |
| New demo primitives | this plan | native | 4 |
| Code long tail | this plan | code | 7 |

### 6.2 Potential Content Catalogue

This is the full shelf implied by the discussion, grouped by what it is and what it costs. Every entry is a candidate primitive; "Tier" is recipe / native / code. Phases reference §5.

#### A. Product-demo primitives (native — the core shelf)

The ones that make a screen recording look produced.

| Primitive | What it does | Key variables | Tier | Phase |
|---|---|---|---|---|
| Browser/App Stage | Puts the recording inside token-native browser, window, or phone chrome, with settle-in and optional screen swap | `chrome`, `title`, `swapAt`, `accent`, `shadow` | native | 4 |
| Zoom-to-Region | Eases the camera into a detected UI region, holds, eases back | `targetRect`, `zoom`, `ease`, `holdMs` | native | 4 |
| Cursor Emphasis | Oversized or spotlighted cursor travels to a control, clicks, settles | `cursorStyle`, `targetXY`, `clickAt`, `label` | native | 4 |
| Click Ripple | Two rings plus subtle press compression on a detected click point | `targetXY`, `pressAt`, `accent` | native | 4 |
| Anchored Callout | Label/card attached to a UI element, tracks it through zooms | `anchorRect`, `text`, `side`, `style`, `arrow` | native | 4 |
| Focus Dim | Dims everything except a rounded region around the active element | `region`, `dim`, `feather` | native | 4 |
| Step Counter | Small numbered badge sequence ("1 · Connect", "2 · Import") | `steps[]`, `position`, `accent` | recipe → native | 3/4 |
| Chapter Card | Full-frame title break between demo sections | `kicker`, `title`, `background`, `duration` | recipe | 3 |
| Lower Third | Name/role/feature bar with entrance and safe-area awareness | `headline`, `subline`, `style`, `position` | recipe | 3 |
| Before/After Wipe | Reveals a second state/screenshot with a wipe | `direction`, `wipeAt`, `ease`, `border` | recipe | 3 |
| Feature Spotlight | A feature card slides in beside the UI, then collapses | `title`, `body`, `icon`, `side` | native | 4 |
| CTA Close | Oversized action line plus button capsule, holds still | `actionLine`, `buttonLabel`, `accent` | recipe | 3 |
| Logo Close | Wordmark letters cascade in, tagline and URL settle | `wordmark`, `tagline`, `url`, `accent` | recipe | 3 |
| Count-Up / Stat | One number eases from start to exact end with a restrained pulse | `start`, `end`, `prefix`, `suffix`, `glow` | native | 4 |
| Chart Story | Bars/line/donut/progress build from data with one accented datum | `type`, `data`, `labels`, `emphasize`, `unit` | native | 4 |
| Timeline/Progress Bar | A progress rail that fills with the demo | `duration`, `label`, `accent` | native | 4 |
| Device Turntable (2D) | A flat device rotates/settles while the recording plays | `device`, `angle`, `shadow` | native | 4 |
| Safe-Area Overlay | Guides for 9:16 / 1:1 social crops | `aspect`, `opacity` | recipe | 3 |

#### B. Recording-aware primitives (the moat)

Simple primitives; the intelligence is in the **input** (capture signals). See §5 phase 5.

| Primitive | Input it consumes | What it generates | Phase |
|---|---|---|---|
| Auto-Zoom on Interaction | Click/typing events | Zoom + focus clips at each interaction | 5 |
| Transcript Chaptering | Transcript topic shifts | Chapter cards + lower thirds | 5 |
| Narration-Synced Captions | Voice track + word timings | Karaoke/badge/minimal caption clips | 5 |
| Dead-Air Trimmer | Audio silence + idle mouse | Proposed cuts with handles | 5 |
| Scroll Story | Long-page scroll telemetry | Paced sections + progress indicators | 5 |
| Form Fill Highlight | Typing/focus events | Field highlights in sequence | 5 |
| Error-to-Fix Story | State transitions / logs | Before/after or callout beat | 5 |
| Onboarding Walkthrough | Navigation trace | Step counter + callouts + chaptering | 5 |

#### C. Style / look packs (parametric over existing renderers — nearly free)

No new renderers. These are `effect-preset`, `background`, `text-style`, `motion`, and `transition` primitives that fill existing engines with tasteful parameter bundles.

| Pack | Built from | Example items | Phase |
|---|---|---|---|
| Filter / Look packs | `color-grade` + `film-grain` + `vignette` + LUTs | Cinematic Teal, Warm Film, Clean SaaS, Vivid Pop, Moody Noir | 1/3 |
| Transition packs | 5 GL transitions + native wipes | Dip-to-color, whip-pan, zoom-blur, cross-zoom, radial wipe, glitch | 1/3 |
| Background moods | 7 generative styles × palettes | Aurora Calm, Cyber Grid, Studio Neutral, Bauhaus Primary, Paper Warm | 1/3 |
| Text style packs | text animator + caption presets | Kinetic, Editorial, Minimal, Bold Slam, Terminal | 1/3 |
| Motion packs | 15 enter/exit animations | Spring Pop, Smooth Rise, Glitch In, Slide Stack | 1/3 |
| Shape motif packs | shape generators | Badges, ticks, arrows, progress rings, speech bubbles | 1/3 |
| Caption packs | 3 caption styles | Karaoke Pop, Minimal Clean, Badge Highlight | 1/3 |
| Brand token pack | brand colors/fonts/spacing | Applied across all primitives | 6 |

#### D. Code-clip long tail (sandboxed, generated)

Reserved for things native primitives should not own. Phase 7.

| Primitive | What it does |
|---|---|
| 3D device turntable | Recording mapped onto a rotating laptop/phone in WebGL |
| Particle/energy intro | Logo assembles from particles |
| Shader backgrounds | Liquid chrome, caustics, flow fields |
| Data-driven scenes | Chart race from CSV, map flyover |
| Code-diff reveal | Animated PR walkthrough for dev-facing products |
| Kinetic typography scenes | Word-level choreography beyond the text animator |
| Rotoscope / style transfer | Redraw footage in a chosen style (code-cartoon-style) |
| Photo-to-3D popup | A still opens into a shallow 3D world |

#### E. Synthetic audio (procedural, no licensing)

Phase 8. Aligns with code-cartoon's synthesized soundtrack model.

| Pack | Contents |
|---|---|
| SFX set | Click, whoosh, pop, chime, page-turn, type-tick, success ding, soft riser, error thud |
| Music moods | Clean corporate, tech minimal, warm acoustic, energetic launch — at a chosen tempo |
| Mix utilities | Auto-duck under narration, −15 LUFS normalization, −1 dBFS true-peak ceiling |

#### F. Generated packs (author role)

The Author agent produces these offline, then they pass QA (phase 6).

| Example pack | Input | Output |
|---|---|---|
| Brand pack from a website | URL / brand tokens | Look pack, lower-third pack, CTA/logo close, background mood |
| Lower-third pack | Brand + role taxonomy | 5–10 style variants with variables |
| Callout pack | Product UI vocabulary | Anchored callout styles, arrow variants |
| Chapter-card pack | Topic list + tone | 6–12 title cards |
| Sticker/overlay pack | Style prompt | Static/animated overlays rendered as assets |
| Transition pack | Motion brief | 5–8 native/GL transitions |

#### G. Whole templates

Higher-level compositions that place primitives for the user (phase 3+).

The Studio template gallery reads compiled `template` manifests. A template
pins each child primitive to a version, maps parent variables into child
settings, and defines relative timing. The gallery previews the composed story
and lets the user set its template-level variables before inserting it. Applying
one expands it into ordinary editable timeline clips. The initial built-in
examples are Guided App Tour and Feature Proof. Saved Studio composition
templates remain a separate project workflow.

| Template | Composition |
|---|---|
| 30s Product Demo | Logo close → problem chapter → app stage + auto-zoom → before/after → CTA |
| Feature Announcement | Hook → UI stage → feature spotlight → stat → CTA |
| Onboarding Walkthrough | Step counter → callouts → chaptering → CTA |
| Bug-Fix Story | Before state → callout → fix → after state → stat |
| Changelog / PR Walkthrough | Chaptering → code-diff → callout → close |
| Podcast / Talking Head | Captions → lower third → b-roll stage → chapters |
| Social Cutdown | Vertical safe-area remix of any of the above |

#### Volume math (why this is tractable)

The perceived breadth does not come from shipping thousands of files. It comes from multiplying a small set of primitives by parameters and styles:

- 8 effect types × ~6 look presets ≈ 48 looks (excluding LUTs).
- 7 background styles × 23 presets × palettes ≈ 100+ background moods.
- 5 GL transitions × direction/duration/easing ≈ 40+ transitions.
- ~14 product-demo primitives × variables ≈ effectively unbounded scene variations.
- 1 brand pack × every primitive = a coherent branded system.

That is a CapCut-scale *surface* built from a few dozen well-specified generators — which is exactly the thesis of this plan.

---

## 7. Testing Strategy

**Unit**
- Manifest schema, variable coercion, registry precedence, search, pack version resolution.
- Editing ops (`insertPrimitive`, `setPrimitiveVars`, flatten) as pure functions.
- Migration parity: registry-sourced content equals current static arrays.

**Render**
- Determinism: same `(primitive, vars, t)` → same pixel hash, twice.
- Preview/export parity: same hash through both paths.
- Golden frames for native primitives (small, stable canvases).
- Existing suite must stay green: `studio-composition-render`, `studio-display-list-parity`, `studio-editing-core`, `studio-doc`, `studio-showcase-presets`, `studio-content-panel`.

**UI**
- Content tab browse/search/insert.
- Generic inspector: each variable type edits and persists.
- Undo/redo across primitive edits.

**Integration / E2E**
- Build a 30s demo from primitives, export, verify duration/fps/size and frame hashes at checkpoints.
- Install a pack, reopen project, verify resolution.
- QA rejection paths.

**Non-functional**
- Sandbox denies network and filesystem.
- Frame budget and timeout enforced.
- Pack install size and cache behavior.

---

## 8. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Scope explosion ("just add content") | Never ships | Enforce phases; recipe tier first; primitive count capped per phase |
| Two renderers drift | Preview/export mismatch | Shared evaluation; parity tests; code tier last |
| Display-list vs legacy primitive drift | A primitive renders differently when the flag flips | Display-list-first, auto-enable for primitive projects, golden-hash parity on both backends |
| Primitive proliferation / low quality | Shelf noise | `useWhen`/`avoidWhen` mandatory; QA gate; deprecation policy |
| AI output uneditable | Product becomes a generator | Manifest + variables mandatory; no opaque primitives in the shelf |
| Sandbox escape / bad generated code | Security | contextIsolation, no node, network block, vendored assets, lint + runtime guards |
| Determinism regressions | Broken exports | Deterministic PRNG only; pixel-hash tests in CI |
| Pack version drift | Projects break | Pin `{packId, version}`; resolve or migrate on open |
| Performance | Slow preview | Per-primitive budgets; cache; prefer Canvas 2D over shader where possible |
| Licensing | Legal | License metadata required; procedural audio first; generated assets tracked |
| Test brittleness | Slow velocity | Small golden canvases; hash only stable primitives |

---

## 9. Open Decisions

1. **Track strategy:** reuse `overlays`/`effects` tracks for native primitives, or introduce a dedicated `content` track type? (Recommendation: reuse for v1, revisit after phase 4.)
2. **Code runtime:** Electron offscreen `BrowserWindow` vs bundled Chromium/HyperFrames sidecar vs `<webview>`. (Recommendation: Electron offscreen first; avoid a second Chromium download.)
3. **Code format:** adopt a HyperFrames-compatible subset (static duration + seek + variables) rather than their full block format. (Recommendation: compatible subset.)
4. **Author location:** in-app agent authoring vs dev-time authoring only. (Recommendation: dev-time first; in-app later behind a flag.)
5. **Pack distribution:** local install only vs remote registry. (Recommendation: local first; remote later with signatures.)
6. **Recipe flattening:** auto-flatten on insert vs keep a primitive reference. (Recommendation: keep reference for round-trip; offer explicit flatten.)
7. **Variable schema versioning:** how to migrate vars when a primitive version changes. (Recommendation: semver + `migrateVars(prev, next)` hook.)
8. **Display-list policy:** auto-enable the display-list renderer for projects containing primitives, or finish legacy parity first. (Recommendation: display-list-first + auto-enable, so there is only one primitive implementation.)
9. **Primitive scope across render targets:** takes only, or also legacy composition documents and the `compile.ts` HTML target. (Recommendation: takes first; compositions and HTML explicitly deferred.)

---

## 10. Success Metrics

- **Shelf size:** ≥ 25 recipe + ≥ 10 native primitives by end of phase 4.
- **Coverage:** ≥ 80% of inserted content is parameterized/editable.
- **Determinism:** 100% of native/code primitives pass double-render hash.
- **Parity:** 100% preview/export hash match in CI fixtures.
- **Agent quality:** ≥ 80% of composer selections accepted without manual correction (measured locally/opt-in).
- **Time-to-demo:** a 30s showcase assembled in < 5 minutes from the shelf.
- **Reliability:** < 1% primitive render failures in export.

---

## 11. Definition of Done (Foundation)

The foundation is complete when:

1. `PrimitiveManifest` is defined, Zod-validated, and documented.
2. Registry resolves builtin/pack/project primitives with version precedence.
3. All existing content is migrated to manifests and the old static arrays are deprecated.
4. Content dock browses/searches/inserts primitives.
5. Generic inspector edits every variable type.
6. Recipe primitives materialize into editable clips.
7. Native `primitive` item type renders deterministically in preview and export on the **display-list** path, with legacy parity or an explicit auto-enable guard.
8. Agent composer tools insert and parameterize primitives.
9. QA gate validates schema, determinism, forbidden APIs, and visual output.
10. Tests cover registry, insertion, inspector, render parity (both backends), and pack lifecycle.
11. Docs cover the contract, authoring, packs, and QA.

---

## 12. Appendix — Key Files & References

**Showcase Studio**
- `src/lib/studio/types.ts` — domain types and payloads
- `src/lib/studio/timeline/evaluate.ts` — frame evaluation
- `src/lib/studio/timeline/convert.ts` — take ↔ timeline projection
- `src/lib/studio/timeline/item-type.ts` — item type resolution
- `src/lib/studio/render/compose.ts` — frame compositing
- `src/lib/studio/render/effects.ts` — effect passes
- `src/lib/studio/render/overlays.ts` — overlay compositing
- `src/lib/studio/editing/index.ts` — pure editing API
- `src/main/tools/studio-editing.ts` — agent tool pattern
- `src/main/db/schema.ts` — persistence + migrations
- `src/main/db/studio-store.ts` — Studio storage
- `src/components/studio/content/*` — content dock
- `src/components/studio/inspector/*` — inspector sections
- `src/components/studio/addons/StudioAddonRegistry.ts` — registry precedent
- `src/lib/studio/showcase-presets.ts` — Zod preset schema
- `src/__tests__/studio-*.test.ts(x)` — test patterns

**Reference projects**
- `/data/projects/clean-room/hyperframes/registry/blocks/*/registry-item.json` — manifest + variables
- `/data/projects/clean-room/hyperframes/registry/components/CATALOG.md` — `use_when` / `avoid_when` / `pairs_with`
- `/data/projects/clean-room/hyperframes/DESIGN.md` — visual system reference
- `/data/projects/clean-room/code-cartoon/skills/code-cartoon/references/engine-api.md` — render API design
- `/data/projects/clean-room/code-cartoon/skills/code-cartoon/references/styles.md` — style DNA
- `/data/projects/clean-room/code-cartoon/skills/code-cartoon/references/hyperframes.md` — deterministic render contract
- `/data/projects/clean-room/code-cartoon/skills/code-cartoon/references/sound.md` — procedural audio

---

## 13. Appendix — Discussion Outline & Decision Trail

This plan is the artifact of a specific discussion. The trail is recorded here so future work does not re-litigate settled points or silently drop rejected options.

### 13.1 How we got here

1. **Starting point.** Showcase Studio began as a screen-recording system; advanced additions turned it into a capable editor that can produce production-grade video.
2. **The content gap.** It lacks the breadth of "content" that makes CapCut and Canva feel deep — effects, overlays, transitions, templates, text styles, music, SFX.
3. **Codebase audit.** We inspected the renderer, timeline, content dock, inspector, editing API, agent tools, and DB schema. Findings: strong deterministic foundation; content is static arrays; 8 effects, 23 background presets, 15 animations, 5 GL transitions, 3 caption styles, primitive shape generators; no contract, registry, or pack system.
4. **First reframe.** "Content" is four different problems with different economics: recipes/presets (cheap), asset packs (expensive/licensing), templates (highest perceived value), procedural/generative (cheap per variation).
5. **First recommendation.** Treat content as data through a Content Pack abstraction; lead with templates; exploit existing renderers for look/motion/transition packs; add overlays/stickers; treat procedural and AI generation as a pack source. Do not try to out-catalogue CapCut.
6. **Generative turn.** The user proposed a procedural, AI-generative approach modeled on HyperFrames and code-cartoon.
7. **Reference research.** HyperFrames: ~210 blocks, `registry-item.json` manifests with typed variables, and a `CATALOG.md` of hero primitives with `use_when` / `avoid_when` / `pairs_with`; deterministic seek-based HTML render. code-cartoon: a drawing engine, style DNA, a single `cues.js` timing source, synthesized audio, and a rigorous contact-sheet/QA loop.
8. **Synthesis.** Content becomes **generators + a contract**. The unit is a primitive, not a file. Native primitives carry editability; code primitives carry reach; generation is a one-time authoring step.
9. **Best-approach decision.** Native-first, generative long tail, generated once and saved. Reject wholesale HyperFrames adoption, raw per-render codegen, and asset-marketplace-first.
10. **Content examples.** Produced the shelf: product-demo primitives, recording-aware primitives, look packs, code long tail, synthesized audio, generated packs, and whole templates — including a 30-second end-to-end walkthrough.
11. **This plan.** Turned the discussion into a phased, codebase-backed implementation plan.
12. **Render pipeline review.** Verified the actual topology: legacy fused renderer vs flag-gated display-list renderer, pure builder vs impure rasterizer, two cameras, caller-owned asset readiness, two export paths, and the HTML compile target. Added §4.9 and adjusted Phase 4, risks, open decisions, and the definition of done.

### 13.2 Decisions and rejected alternatives

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Unit of content | Primitive (manifest + variables + render) | Asset file / media pack | Editability, determinism, agent composability |
| Content strategy | Native-first, generative tail | CapCut-style catalogue volume | We cannot win a licensing/marketplace race; generators scale better |
| Engine | Keep the typed native renderer as source of truth | Replace with HyperFrames/HTML | Would displace the timeline, inspector, and recording-aware model |
| Code generation | Generate once, persist, QA, reuse | Generate per render | Determinism, cost, latency, offline use, refineability |
| Code execution | Sandboxed escape hatch (phase 7) | Raw codegen in the render loop | Security, determinism, preview/export parity |
| Selection | `useWhen`/`avoidWhen`/`pairsWith` metadata | Let the agent guess from titles | Proven by HyperFrames' `CATALOG.md`; improves selection quality |
| Differentiator | Recording-aware primitives | Generic overlays/stickers | Uses our capture pipeline; neither CapCut nor HyperFrames can match it |
| Generative models | Source material for assets | In the render loop | Non-deterministic, costly, offline-hostile |
| Audio | Procedural synthesis | Licensed music/SFX library | Removes licensing from the critical path |
| Recipe vs native | Recipe first, native for real render units | Native only from day one | Ships value early; de-risks the renderer change |
| Primitive rendering | Display-list-first, one implementation | Duplicate in `compose.ts` and `program.ts` | Avoid backend drift; one golden-hash contract |
| Primitive geometry API | Pure `layout()` + impure `paint()` | Single `render(ctx, t, vars)` | Matches the existing builder/rasterizer boundary and testability |
| Camera space | Per-primitive `content` / `screen` | One implicit space | Callouts/cursors must stay legible during zoom |
| Track model | Reuse overlay/effect tracks for v1 | New track type immediately | Minimal migration; revisit after phase 4 |

### 13.3 Open questions still owned by the product

These were raised but deliberately left open; they do not block the foundation.

1. **Center of gravity:** interactive editing session vs unattended batch generation. The current plan assumes interactive; batch would shift ~20% toward code primitives and raw codegen.
2. **Track strategy:** when (if ever) to introduce a dedicated `content` track type.
3. **Code runtime:** Electron offscreen vs bundled Chromium vs a HyperFrames sidecar.
4. **Authoring location:** dev-time authoring vs in-app agent authoring.
5. **Pack distribution:** local-only vs remote registry with signatures.
6. **Recipe identity:** keep a primitive reference or auto-flatten into clips.
7. **Variable migration:** how to migrate variables across primitive versions.

### 13.4 The one metric that keeps the strategy honest

**Share of on-screen content that is parameterized/editable vs. opaque.** If it trends opaque, the product has become a video generator, not an editor. The primitive contract is the guardrail.

