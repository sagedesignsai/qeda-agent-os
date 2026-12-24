# Monorepo migration

Qeda is moving from a single Electron package to a Bun workspace. Phase 0 cleaned leftover boilerplate and a broken diagnostics IPC path. Phase 1 enabled the workspace. Phase 2 extracted the shared IPC, agent-core, and Copilot UI foundations. Phase 3 modularized persistence into `@qeda/db-core`.

## Current layout

```
qeda-agent-os/                 Electron desktop app (repo root)
├── src/                       Main, preload, renderer, shared UI
│   ├── main/ipc/channels.ts   Thin re-export of `@qeda/ipc-contracts`
│   └── main/db/schema.ts      Thin re-export of `@qeda/db-core`
├── release/app/               Packaged app manifest + native modules
├── plugins/qeda-builder/      Workspace package (`@qeda/opencode-builder`)
├── packages/
│   ├── ipc-contracts/         `@qeda/ipc-contracts` — channel map, types, allowlist
│   ├── db-core/               `@qeda/db-core` — domain DDL, registry, migration runner
│   ├── agent-core/            `@qeda/agent-core` — capability, budget, usage helpers
│   └── copilot-ui/            `@qeda/copilot-ui` — shell, token badge, chat hooks
└── systems/                   Reserved for later domain systems
```

Root `package.json` workspaces:

```json
"workspaces": ["packages/*", "systems/*", "plugins/*"]
```

The Electron app stays at the repository root so `electron-vite`, `release/app`, and `verify.sh` keep working. `bunfig.toml` sets `install.linker = "hoisted"` so enabling workspaces does not switch the root install to isolated `node_modules`.

## Package boundary rules

- Shared contracts and libraries live under `packages/*` and use `@qeda/*` names.
- Domain systems that are not yet extracted stay in `src/` until a later phase.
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
- Store modules (`src/main/db/*.ts` besides schema) still live in the Electron app.
- Some live IPC channels used by correspondence, voiceover, PTY, and title-card exporters are allowlisted but not yet declared on `IpcChannels`.
- `src/main/tools/capability.ts`, `approval-mode.ts`, `src/main/ai/context-*.ts`, `src/hooks/use-agent-chat.ts`, and the Copilot shell files remain as re-export shims.
- `vercel.json` stays in the repo with `"ignoreCommand": "exit 0"` so the connected Vercel project skips this Electron app instead of attempting a web deploy.

## Remaining phases

**Phase 4 — Extract `systems/builder` and other domain systems.** Move cohesive product surfaces into `systems/*` with explicit package APIs. Builder is the first candidate.

**Phase 5 — Relocate the desktop app.** Move the Electron app into an `apps/*` workspace package after the shared packages and systems no longer depend on root-relative `src/` paths.

Until Phase 5, keep using the root scripts: `bun run typecheck`, `bun run build`, `bun test`, `./verify.sh`, and `bun run build:opencode-plugin`.
