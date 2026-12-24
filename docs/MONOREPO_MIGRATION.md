# Monorepo migration

Qeda is moving from a single Electron package to a Bun workspace. Phase 0 cleaned leftover boilerplate and a broken diagnostics IPC path. Phase 1 enabled the workspace. Phase 2 extracted the shared IPC, agent-core, and Copilot UI foundations. Phase 3 modularized persistence into `@qeda/db-core`. Phase 4 extracted the first vertical system, `@qeda/system-builder`.

## Current layout

```
qeda-agent-os/                 Electron desktop app (repo root)
├── src/                       Main, preload, renderer, compatibility shims
│   ├── main/ipc/channels.ts   Thin re-export of `@qeda/ipc-contracts`
│   ├── main/db/schema.ts      Thin re-export of `@qeda/db-core`
│   └── main/builder-host.ts   Electron/DB/settings adapters for Builder
├── release/app/               Packaged app manifest + native modules
├── plugins/qeda-builder/      Workspace package (`@qeda/opencode-builder`)
├── packages/
│   ├── ipc-contracts/         `@qeda/ipc-contracts` — channel map, types, allowlist
│   ├── db-core/               `@qeda/db-core` — domain DDL, registry, migration runner
│   ├── agent-core/            `@qeda/agent-core` — capability, ACP, plan, process helpers
│   ├── copilot-ui/            `@qeda/copilot-ui` — shell, token badge, chat hooks
│   └── ui/                    `@qeda/ui` — shadcn primitives, ai-elements, plan chrome
└── systems/
    └── builder/               `@qeda/system-builder` — first extracted domain system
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

### System package contract (Phases 4b+)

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

**Phase 4b+ — Extract the remaining domain systems** using the contract above: `studio`, `motion`, `trace`, `terminal`, `music`, `workspace`.

**Phase 5 — Relocate the desktop app.** Move the Electron app into an `apps/*` workspace package after the shared packages and systems no longer depend on root-relative `src/` paths.

Until Phase 5, keep using the root scripts: `bun run typecheck`, `bun run build`, `bun test`, `./verify.sh`, and `bun run build:opencode-plugin`.
