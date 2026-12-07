# Copilot tools

**Phase:** 1.5 (contract), 3 (UI)
**Dependencies:** `op-contract-v2.md`, `document-model-v4.md`, `persistence.md`
**Master spec:** §13.1–§13.6, §13.8–§13.10
**Goal:** the agent contract — an editing copilot that reads the project,
plans multi-step work, and applies atomic op batches directly to the active
document copy (one undoable turn, conflict-guarded on save), calling the same
ops as the UI.

## What the copilot is

A scene-editing copilot inside Motion. It reads the project, plans when useful,
and applies op batches directly through the op registry (`applyMotionCommand`).
Every scene action it can take routes through the same op layer the UI uses.
In addition to its Motion scene tools, it has access to the shared core
toolkit (project context, web search, vision preview scoring, illustration).

## Tools

Motion-specific tools (each a thin wrapper over the same services the UI uses):

| Tool | Purpose | Mutates? |
| --- | --- | --- |
| `getMotionCapability` | Compact engine manifest (full dump on `include: 'manifest'`), composition patterns, recipes, and `copilot-contract.md`. | No |
| `motion.inspect` | Scoped document read (`context`, `scene`, `node`, `search`), capped to 50 items. | No |
| `motion.asset.search` | Search downloadable model catalogs (Poly Haven or Sketchfab); returns license and attribution. | No |
| `motion.asset.variants` | List supported GLB variants and license details for a catalog result. | No |
| `motion.asset.import` | Download and register the explicitly selected model in the current Motion bundle. | Yes |
| `motion.scene.director` | Add, update, remove, or reparent scene nodes in an atomic batch. | Yes |
| `motion.scene.keyframe` | Add/update/remove keyframes on animation channels (seconds, not frames). | Yes |
| `motion.node.builder` | Create configured nodes from registered node types. | Yes |
| `motion.procedural.model` | Generate bounded procedural geometry (array, radial, grid, scatter, curve). | Yes |
| `motion.environment` | Configure scene environment, sky, lighting, and fog. | Yes |
| `motion.motion.bake` | Import/bake motion tracks (e.g. Blender track data). | Yes |
| `applyMotionRecipe` | Expand and apply a built-in recipe (`product-hero`, `stinger-3d`, `data-viz`). | Yes |
| `worldbuilder.generateFromLocation` | Fetch terrain/elevation data and generate a site in the scene. | Yes |
| `worldbuilder.swapModelPool` | Swap models in a generated worldbuilder pool. | Yes |
| `buildModel` | Delegate a multi-part hero asset to the Model Builder subagent and import as ops. | Yes |
| `lintMotionProject` | Preflight checks (blocking issues and warnings) without changing anything. | No |
| `renderMotionPreview` | Render a still PNG frame via the hidden export window and return a `qeda-media://motion-preview/...` URL. | No |
| `createPlan` / `updatePlanItem` | Optional turn checklist for multi-step builds. | No (turn UI only) |

## Direct-apply lifecycle

```
User instruction
  → getMotionCapability (if new scene) → motion.inspect (if editing existing nodes)
  → (optional) motion.asset.search → motion.asset.variants → motion.asset.import
  → (optional) createPlan
  → direct op tools (motion.scene.director, keyframe, node.builder, procedural.model, etc.)
     → applied atomically to turn's in-memory document copy
  → lintMotionProject → renderMotionPreview (+ optional scorePreview)
  → main saves document with expectedRevision guard
     ├── revision matches → motion:document-changed pushed to editor (one undo entry)
     └── revision conflict → motion-copilot:drift emitted; user's editor copy wins
```

Rules:
- No plan card or approval pause in the copilot turn: `motion.scene.director` is
  classified `destructive` with an explicit `not-applicable` override so
  the editor records one undoable turn and a save conflict preserves the
  user's copy.
- Applying a turn's mutations creates one undo entry in the editor store.
- If the document revision changed while the copilot was working, the main
  process emits `motion-copilot:drift` and keeps the user's editor copy.
- Motion's marketplace currently supports Poly Haven and Sketchfab models.
  Poly Pizza is not yet supported by Motion's own asset client or these tools.
- Keep provider, creator, license, attribution, and source-page details when
  reporting imported assets. Do not imply an asset was placed unless a scene
  node referencing its returned `assetId` was also added.

## Context assembly

Assembled by the main process, not the model. The model cannot request arbitrary
files.

Always included: engine manifest summary (node types, op ids, schema version),
project summary (name, output, scene count, duration, brand colors/fonts), active
scene summary (node tree names/types/parents, track/clip names, timeline
duration, work area, play mode), current selection and playhead, lint summary,
user instruction.

On demand: full node props for selected node + children, animated channels,
asset metadata (names, kinds, dimensions, missing flags), brand kit, recent op
history (last 10 labels), compact list of other scenes (names/durations only).

Never included: binary asset bytes, absolute filesystem paths, API keys/settings,
full documents for every scene by default.

Token budget: system prompt + manifest under ~6k tokens; context under ~20k;
leave room for the plan. If the project is too large, summarize and ask the user
to narrow scope.

## Prompt and behavior rules

System prompt encodes:
- "You are a motion design copilot inside Qeda. You directly modify the scene
  using your op tools."
- "Use the op registry. Never invent an op, node type, or property."
- "Prefer small, reversible changes. Explain the creative intent."
- "Call `motion.inspect` before editing existing nodes. Never invent asset ids,
  node ids, or clip ids."
- "If the user's request is ambiguous, ask one clarifying question or propose
  two directions."
- "Do not claim a visual check unless `renderMotionPreview` returned a frame."
- "If lint reports an error, fix it or explain why you cannot."
- "Keep summaries short; the diff is the detail."

Common intents → tools:
- "Make it more premium" → read scene, propose slower camera, softer light,
  more negative space, easing changes.
- "Add a call to action" → add text node, fade in, place in safe area.
- "Fix the timing" → read clips/keys, propose trims/moves, show diff.
- "Use our brand" → read brand, propose color/font updates to selected nodes.
- "Make a 9:16 version" → duplicate project/scene, change output, reframe
  camera, warn about layout.
- "Why is export blocked?" → lint/preflight, explain missing assets/fonts.
- "Render it" → prepare render plan, ask for confirmation, call
  `motion.render` only after.

## Safety and privacy

- No filesystem, shell, network, or Electron APIs. Only the tools in §13.3.
- Asset import is user-initiated or explicitly confirmed.
- Render is user-initiated.
- Cannot disable lint, approval, or revision guards.
- Tool inputs validated against JSON Schema + op registry; unknown fields
  rejected.
- Prompt injection from project text (node names, asset names) treated as data,
  not instructions. Tool layer does not grant capability based on text.
- Project is local. If a cloud model provider is configured, the context above
  is sent to that provider. UI states this in Settings; Motion adds no second
  cloud path.

## Evaluation

Track locally (opt-in): plan acceptance rate, immediate undo rate after apply,
lint errors per plan, revision conflicts per session, median time request→plan,
token usage, "Show me" usage, failed tool calls. A plan applied and undone
within 10s is a failure — review those transcripts first.

## Acceptance criteria

- The copilot can only mutate the document through the op registry (`applyMotionCommand`).
- If the editor's document revision advanced during a turn, the save is rejected
  with `motion-copilot:drift` and the user's copy is kept.
- The copilot can complete "add a call to action" and "fix the timing" on the
  starter project without inventing ids (via `motion.inspect`).
- The copilot can explain why export is blocked using `lintMotionProject`.
- With the copilot disabled, every one of those tasks is still possible by
  hand.

## Files to touch

- `src/main/ipc/handlers/motion-copilot.ts` — plan/apply/stream IPC.
- `src/lib/motion/plan.ts`, `lint.ts`, `recipes.ts` — contract.
- `src/hooks/use-motion-copilot.ts` — client state.

## Tests

- Integration test: scripted "add a call to action" through tools → apply → one
  undo entry.
- Stale plan rejection test.
- Destructive plan double-confirm test.
- Lint-before-plan test.
