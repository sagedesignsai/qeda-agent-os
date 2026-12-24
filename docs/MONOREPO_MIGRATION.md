# Monorepo migration

Qeda is moving from a single Electron package to a Bun workspace. Phase 0 cleaned leftover boilerplate and a broken diagnostics IPC path. Phase 1 enabled the workspace. Phase 2 extracted the shared IPC, agent-core, and Copilot UI foundations. Phase 3 modularized persistence into `@qeda/db-core`. Phase 4 extracted the first vertical system, `@qeda/system-builder`. Phase 4b extracted Showcase Studio as `@qeda/system-studio`. Phase 4c extracted Motion, Worldbuilder, 3D Model Builder, and Blender as `@qeda/system-motion`.

## Current layout

```
qeda-agent-os/                 Electron desktop app (repo root)
├── src/                       Main, preload, renderer, compatibility shims
│   ├── main/ipc/channels.ts   Thin re-export of `@qeda/ipc-contracts`
│   ├── main/db/schema.ts      Thin re-export of `@qeda/db-core`
│   ├── main/builder-host.ts   Electron/DB/settings adapters for Builder
│   ├── main/studio-host.ts    Electron/DB/settings adapters for Studio
│   ├── main/motion-host.ts    Electron/DB/settings adapters for Motion
│   ├── renderer/studio-renderer-host.ts  Desktop chrome + Motion/Trace frame backends
│   └── renderer/motion-renderer-host.ts  Desktop MessageList adapter for Motion
├── release/app/               Packaged app manifest + native modules
├── plugins/qeda-builder/      Workspace package (`@qeda/opencode-builder`)
├── packages/
│   ├── ipc-contracts/         `@qeda/ipc-contracts` — channel map, types, allowlist
│   ├── db-core/               `@qeda/db-core` — domain DDL, registry, migration runner
│   ├── agent-core/            `@qeda/agent-core` — capability, ACP, plan, process helpers
│   ├── copilot-ui/            `@qeda/copilot-ui` — shell, token badge, chat hooks
│   ├── media-core/            `@qeda/media-core` — shared renderer audio context helpers
│   └── ui/                    `@qeda/ui` — shadcn primitives, ai-elements, plan chrome
└── systems/
    ├── builder/               `@qeda/system-builder` — first extracted domain system
    ├── studio/                `@qeda/system-studio` — Showcase Studio recorder, timeline, render
    └── motion/                `@qeda/system-motion` — Motion, Worldbuilder, Model Builder, Blender
```

Root `package.json` workspaces:

```json
"workspaces": ["packages/*", "systems/*", "plugins/*"]
```

The Electron app stays at the repository root so `electron-vite`, `release/app`, and `verify.sh` keep working. `bunfig.toml` sets `install.linker = "hoisted"` so enabling workspaces does not switch the root install to isolated `node_modules`.

## Package boundary rules

- Shared contracts and libraries live under `packages/*` and use `@qeda/*` names.
- Domain systems that are not yet extracted stay in `src/` until a later phase.
- Extracted systems live under `systems/*` as `@qeda/system-*` packages and may depend only on `packages/*`.
- Plugins live under `plugins/*`.
- Native addons stay in `release/app/package.json` and `release/app/node_modules`: `better-sqlite3`, `sqlite-vec`, `node-pty`, `@nut-tree-fork/nut-js`, `music-tag-native`. Do not hoist them into the root workspace.
- `@qeda/db-core` contains SQL strings and a lightweight migration runner only. `src/main/db/client.ts` still loads `better-sqlite3` and `sqlite-vec`.
- `electron.vite.config.ts` bundles `@qeda/*` TypeScript and keeps those native modules external.
- Renderer code must not import Electron, Node, or `src/main/db`. IPC types stay on the contract surface.
- Preload `invoke` / `on` / `once` reject channel names that are not on `IPC_CHANNEL_ALLOWLIST`.
- A package may depend on another `@qeda/*` package. The desktop app may depend on packages.

## Phase 3 status

Completed:

- `packages/db-core/src/schema/*` holds domain DDL slices for chat, core/RAG, workspace, projects, tasks, terminal, documents, studio/voiceover, builder, correspondence, motion/trace, music, presence, and usage.
- `packages/db-core/src/registry.ts` composes `MIGRATION_STATEMENTS` in the original order, including FTS5 `pages_fts`. `CREATE_EMBEDDINGS` remains a sqlite-vec helper created by `client.ts`.
- `applyMigrations` runs against a lightweight `{ exec, prepare }` adapter and does not import native bindings.
- `src/main/db/schema.ts` is a re-export shim.
- `verify.sh` validates the composed `@qeda/db-core` registry.

Remaining shims and caveats for Phase 4 (`systems/builder` extraction):

- `@qeda/ipc-contracts` still type-imports domain models from `src/`.
- `@qeda/copilot-ui` still renders through app UI primitives in `src/`.
- Store modules other than Builder (`src/main/db/*.ts` besides schema and the Builder shims) still live in the Electron app.
- Some live IPC channels used by correspondence, voiceover, PTY, and title-card exporters are allowlisted but not yet declared on `IpcChannels`.
- `src/main/tools/capability.ts`, `approval-mode.ts`, `src/main/ai/context-*.ts`, `src/hooks/use-agent-chat.ts`, and the Copilot shell files remain as re-export shims.
- `@qeda/copilot-ui` still imports `MessageList` and a few renderer hooks from `src/`.
- `@qeda/ipc-contracts` still type-imports non-Builder domain models from `src/`.
- `vercel.json` stays in the repo with `"ignoreCommand": "exit 0"` so the connected Vercel project skips this Electron app instead of attempting a web deploy.

## Phase 4 status — `systems/builder`

Completed: coding Builder is `@qeda/system-builder`. The 3D Model Builder / Architect / Blender live surface and Motion Worldbuilder stayed in `src/` because they belong to later Motion extraction.

### Builder dependency and sharing map

**Moved to `packages/*` (shared):**

| Shared piece | Destination | Why it is shared |
| --- | --- | --- |
| Coding Builder IPC types, preview/session/workspace contracts, MCP settings types, ACP types, `CodeProject`, OpenCode detection/registration types, agent-plan types, localhost URL helper | `@qeda/ipc-contracts` | Renderer, main, Settings, Projects, Studio, and Chat all consume these contracts. This also removes Builder-related `packages/ipc-contracts` → `src/` imports. |
| 3D Model Builder contract types (`modes`, `live`, `references`) | `@qeda/ipc-contracts` | IPC already exposed them; they are not coding-Builder runtime. |
| ACP client runtime | `@qeda/agent-core` | Protocol client is Electron-free and reusable by Terminal later. Terminal still has its own PTY ACP manager. |
| `PlanManager` + `createPlanTools` | `@qeda/agent-core` | Used by Builder, Chat, Terminal, and every copilot. |
| Shell env + headless process service | `@qeda/agent-core` | `TerminalService` was already shared by Terminal and Builder preview/coding tools. Session env persistence is injected. |
| shadcn primitives, ai-elements, `PlanPanel`, `PromptCapsule` | `@qeda/ui` | Builder and the rest of the app share these UI primitives. `src/components/ui/*` and `src/components/ai-elements/*` are shims. |

**Moved to `systems/builder` (system-owned):**

- Main engines: local ToolLoopAgent, OpenCode client, ACP adapter, session manager, workspace/git, preview process, coding tools
- OpenCode detection/registration/bridge/runtime-config/session-binding
- E2B sandbox lifecycle
- Builder session + code-project stores (SQL only; DB handle injected)
- Builder IPC registration (`builder:*` and `opencode:*`)
- Renderer page, components, hooks, Monaco host

**Still injected from Electron main (`src/main/builder-host.ts`):**

- `ipcMain`, `app` paths, `shell.openExternal` / `showItemInFolder`
- `getDb()` (`better-sqlite3` stays in `src/main/db/client.ts`)
- `getSettings()`, project lookup, RAG `indexCodeProjectFiles`
- `resolveModel`, MCP tool loading, E2B service key

**Left in `src/` on purpose:**

- 3D Model Builder runtime: `src/main/builder/modes/**`, `reference-critic.ts`, `src/lib/builder/model-package.ts`, model-builder IPC/tools/UI
- Settings views (`BuilderMcpView`, `OpencodeSetupCard`) — app chrome that reads shared contracts
- `plugins/qeda-builder` (`@qeda/opencode-builder`) — OpenCode plugin, no dependency on the system package

### Remaining shims

Tracked compatibility re-exports (safe to delete after call sites move):

- `src/lib/builder/{activity,engine,interactions,preview,session,types,workspace,modes,live,references}.ts`
- `src/lib/agent-plan.ts`, `src/lib/acp/**`
- `src/main/builder/{acp-engine,client,code-projects,local-engine,preview,session-events,session-manager,workspace}.ts`
- `src/main/builder/tools/coding-tools.ts`
- `src/main/ipc/handlers/builder.ts`, `opencode-setup.ts`
- `src/main/db/builder-sessions.ts`, `code-projects.ts`
- `src/main/opencode/**`, `src/main/sandbox/**`
- `src/main/ai/plan-manager.ts`, `shell-env.ts`, `src/main/tools/plan.ts`, `src/main/terminal/service.ts`
- `src/renderer/pages/Builder.tsx`, `src/renderer/monaco.ts`
- `src/components/builder/**`, coding `src/hooks/use-builder-*.ts`
- `src/components/ui/**`, `src/components/ai-elements/**`, `src/components/plan/PlanPanel.tsx`, `src/components/agent-ui/PromptCapsule.tsx`

## Phase 4b status — `systems/studio`

Completed: Showcase Studio is `@qeda/system-studio`. Document Studio / PDF (`src/lib/pdf-studio/**`) stayed in `src/` because it belongs to the documents system, not Showcase Studio. Motion Worldbuilder, Trace editors, Music, and Settings chrome stayed in `src/` for later extractions.

### Studio dependency and sharing map

**Moved to `packages/*` (shared):**

| Shared piece | Destination | Why it is shared |
| --- | --- | --- |
| Studio take/composition/timeline/media/pack/procedural-audio/showcase-preset contracts | `@qeda/ipc-contracts` | Renderer, main, IPC, Projects, and later Motion/Trace all consume these types. |
| Motion document/timeline/transition/sequence/showcase-program types | `@qeda/ipc-contracts` | Studio pins Motion programs; Motion itself is not extracted yet. |
| Trace document/filter types and element type contracts | `@qeda/ipc-contracts` | Studio pins Trace programs; Trace editors still live in `src/`. |
| TTS asset types and chat `Session` | `@qeda/ipc-contracts` | Studio voiceover and copilot IPC already exposed them. |
| `useIpcInvoke` / `useIpcEvent`, `useProjectScope`, agent-plan hooks | `@qeda/copilot-ui` | Studio, Builder, Chat, and other copilots share these renderer hooks. |
| `PageHeader`, `OverflowMenu`, `TraceTransformGizmo`, gizmo geometry | `@qeda/ui` | Studio, Trace, and app chrome share these primitives. |
| Nested subagent runner | `@qeda/agent-core` | Studio edit subagent and later systems reuse the same helper. |
| Renderer `AudioContext` helpers | `@qeda/media-core` | Studio, Music, and soundscapes share one audio context. |

**Moved to `systems/studio` (system-owned):**

- Main services: recorder, export, draft, media prep/migration/rehome/cleanup, thumbs, primitive packs, project media, sign-in handoff
- Studio / composition / voiceover DB stores (SQL only; DB handle injected)
- Studio tools, policies, copilot/showcase/voiceover agents, and `studio:*` IPC registration
- Renderer pages, canvas/timeline/inspector/content/copilot UI, hooks, and the HTML composition compiler (`doc` / `compile` / `tokens`)

**Still injected from Electron (`src/main/studio-host.ts` and `src/renderer/studio-renderer-host.ts`):**

- `ipcMain`, `app` paths, desktop capture, dialogs, screen/cursor, power-save blocker, notifications
- `getDb()` (`better-sqlite3` stays in `src/main/db/client.ts`)
- `getSettings()`, project lookup, model/provider resolution, TTS, usage capture
- Computer-use, browser-use, filesystem, skills, Trace/Motion stores and tools
- Builder preview controller (injected; Studio never imports `@qeda/system-builder`)
- Renderer chrome: `ActiveProjectNotice`, `ProjectFileBrowserDialog`, `AssetSearchDialog`
- Trace SVG frame backend and Motion R3F frame backend (`src/renderer/studio-motion-backend.ts`)

**Left in `src/` on purpose:**

- `src/main/media/studio.ts` — desktop `qeda-media://` protocol adapter that resolves Studio ids through store shims and the shared range server in `src/main/media/http.ts`. Music/Motion keep the same pattern until those systems extract.
- `src/lib/pdf-studio/**` — Document Studio / PDF composer, not Showcase Studio.
- `src/components/motion/**`, `src/lib/motion/**` runtime (except lifted types), Trace editors, Music, Settings views, Projects chrome, and asset search dialogs.
- `src/lib/trace/elements/**` runtime types remain the Trace source of truth; `@qeda/ipc-contracts` holds a copy so Studio and IPC can compile without importing `src/`.
- Compatibility re-export shims at the old Studio paths so not-yet-extracted systems and existing tests keep compiling.

### Remaining Studio shims

Tracked compatibility re-exports (safe to delete after call sites move):

- `src/lib/studio/**`, `src/lib/studio-types.ts`, `src/lib/image-bitmap-lifetime.ts`
- `src/lib/studio/primitives/motion/frame-host.ts` (re-exports the desktop Motion backend)
- `src/lib/motion/{types,transitions,sequence,showcase-program}.ts`, `src/lib/trace/{types,filters/types}.ts`, `src/lib/trace/gizmo/geometry.ts`, `src/lib/tts/types.ts`
- `src/lib/audio/context.ts`
- `src/main/studio-*.ts`, `src/main/db/studio-*.ts`, `src/main/ipc/handlers/studio*.ts`
- `src/main/ai/studio-*.ts`, `src/main/tools/studio*.ts`, `src/main/tools/policies/studio.ts`, `src/main/tools/subagent.ts`
- `src/renderer/pages/Studio.tsx`, `src/renderer/pages/StudioComposition.tsx`
- `src/components/studio/**`, `src/hooks/use-studio*.ts`, `src/hooks/use-timeline-*.ts`, `src/hooks/use-primitive-registry.ts`, `src/hooks/use-voiceover-copilot-chat.ts`
- `src/components/PageHeader.tsx`, `src/components/OverflowMenu.tsx`, `src/components/trace/gizmo/TraceTransformGizmo.tsx`
- `src/hooks/use-ipc.ts`, `src/hooks/use-project-scope.ts`, `src/hooks/use-agent-plan.ts`

Intentionally deferred:

- `@qeda/ipc-contracts` still type-imports models from unextracted systems (`src/main/ai/settings`, Trace editors, Motion stores, Music, Workspace, Chat).
- `@qeda/copilot-ui` still imports `MessageList`, `use-agent-chat` stream helpers, and `use-offline-ai` from `src/`.
- Studio copilot still reaches Trace/Motion/Builder through the injected host rather than sibling system packages.

## Phase 4c status — `systems/motion`

Completed: Motion is `@qeda/system-motion`. This includes the 3D scene editor, Worldbuilder, 3D Model Builder / Architect / Blender live integration, Motion copilots, and the Motion timeline kit. Coding Builder (`/builder`) remains `@qeda/system-builder`. Trace editors, Music, Workspace, and Settings chrome stayed in `src/` for later extractions.

### Motion dependency and sharing map

**Moved to `packages/*` (shared):**

| Shared piece | Destination | Why it is shared |
| --- | --- | --- |
| Motion project/asset/worldbuilder/remote/local-model/export IPC types | `@qeda/ipc-contracts` | Renderer, main, IPC domain maps, and Studio already consumed these contracts. This removes Motion-related `packages/ipc-contracts` → `src/` imports. |
| Worldbuilder data contracts | `@qeda/ipc-contracts` | Pure types used by IPC, Motion UI, and Worldbuilder services. |
| `ColorField` | `@qeda/ui` | Motion inspector and Settings Appearance both edit colours with the same control. |

**Moved to `systems/motion` (system-owned):**

- Main services: project/asset stores, local/remote model libraries, render host/jobs, showcase packaging, Worldbuilder sources/service
- Blender headless runner, live session, Architect/hard-surface modes, reference critic
- Motion / Model Builder / Worldbuilder tools, policies, copilots, and `motion:*` / `motion-copilot:*` / `model-builder:*` / `builder-live:*` IPC registration
- Renderer pages, scene/timeline/viewport/inspector/export UI, Model Builder dialog, hooks, and the Motion-only timeline kit

**Still injected from Electron (`src/main/motion-host.ts` and `src/renderer/motion-renderer-host.ts`):**

- `ipcMain`, `app` paths, dialogs, shell, `nativeImage`, hidden render windows
- `getDb()` (`better-sqlite3` stays in `src/main/db/client.ts`)
- `getSettings()`, model/provider/vision resolution, MCP, skills, usage capture
- Shared core agent tools and policies
- Renderer `MessageList`

**Studio / Trace relations:**

- `systems/studio` still reaches Motion only through `StudioHost` (`getMotionProjectStore`, `createMotionTools`, showcase packaging). Studio never imports `@qeda/system-motion`.
- `src/renderer/studio-motion-backend.ts` stays in desktop composition and now loads Motion's export stage from `@qeda/system-motion/renderer`.
- Trace keeps its own projects, editors, and `trace:*` IPC. The historical `nova-trace-2d-vector-motion` channel map is Trace, not Motion.
- Studio motion cards / composition-motion remain Studio chrome.

**Left in `src/` on purpose:**

- `src/main/media/{motion,motion-preview,blender-preview,builder-live}.ts` — desktop `qeda-media://` protocol adapters, same pattern as Studio media.
- `src/renderer/motion-render.tsx` / `motion-render.html` — electron-vite hidden-window entry.
- `src/renderer/studio-motion-backend.ts` — Studio↔Motion frame backend composition.
- Trace, Music, Workspace, Settings, Projects chrome, and Chat `MessageList`.
- Compatibility re-export shims at the old Motion paths so not-yet-extracted systems and existing tests keep compiling.

### Remaining Motion shims

Tracked compatibility re-exports (safe to delete after call sites move):

- `src/lib/motion/**`, `src/lib/timeline/**`, `src/lib/blender-preview.ts`, `src/lib/builder/model-package.ts`
- `src/components/motion/**`, `src/components/model-builder/**`, `src/components/timeline/**`
- `src/hooks/use-motion-*.ts`, `src/hooks/use-model-builder.ts`, `src/hooks/use-builder-live.ts`
- `src/main/motion/**`, `src/main/blender/**`, `src/main/builder/modes/**`, `src/main/builder/reference-critic.ts`, `src/main/builder-references-store.ts`
- `src/main/ai/{motion-*,model-builder-agent,blender-specialist-agent}.ts`
- `src/main/tools/{motion*,worldbuilder,blender,builder-architect,builder-live,builder-package,model-builder-subagent}.ts`
- `src/main/tools/policies/{motion,model-builder}.ts`
- `src/main/ipc/handlers/{motion-*,model-builder,builder-live,builder-references}.ts`
- `src/renderer/pages/Motion.tsx`, `src/renderer/pages/MotionBrowser.tsx`

Intentionally deferred:

- `@qeda/ipc-contracts` still type-imports models from unextracted systems (Trace editors, Music, Workspace, Chat, Settings).
- `@qeda/copilot-ui` still imports `MessageList`, `use-agent-chat` stream helpers, and `use-offline-ai` from `src/`.
- Media protocol adapters stay in `src/main/media` until a later desktop relocation.

### System package contract (Phases 4c+)

Every later system (`studio`, `motion`, `trace`, `terminal`, `music`, `workspace`) should follow this template:

1. **Package:** `systems/<name>` → `@qeda/system-<name>` with `exports`: `.`, `./main`, `./renderer`.
2. **Layering:** `src/` (desktop) → `systems/<name>` → `packages/*`. A system never imports another system or `src/`.
3. **Shared first:** if two systems need a type, helper, process abstraction, or UI primitive, extract it to `packages/*` before moving either system.
4. **Host injection:** native addons, Electron globals, settings, and cross-cutting services stay in `src/main` and are bound through a typed host (`bindXHost`) before IPC registration.
5. **Manifest:** export IPC registration factories, store factories, tools/engines, and renderer page/UI entrypoints.
6. **Shims:** leave thin re-exports at the old `src/` paths and list them in this document.
7. **Boundary test:** assert no Electron/native/`src/`/cross-system imports and that the manifest exports the registration + renderer entrypoints.
8. **Plugin rule:** OpenCode or other sidecar plugins stay in `plugins/*` and must not import a system package.

## Remaining phases

**Phase 4d+ — Extract the remaining domain systems** using the contract above: `trace`, `terminal`, `music`, `workspace`.

**Phase 5 — Relocate the desktop app.** Move the Electron app into an `apps/*` workspace package after the shared packages and systems no longer depend on root-relative `src/` paths.

Until Phase 5, keep using the root scripts: `bun run typecheck`, `bun run build`, `bun test`, `./verify.sh`, and `bun run build:opencode-plugin`.
