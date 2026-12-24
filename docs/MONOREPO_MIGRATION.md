# Monorepo migration

Qeda is moving from a single Electron package to a Bun workspace. Phase 0 cleaned leftover boilerplate and a broken diagnostics IPC path. Phase 1 enabled the workspace. Phase 2 extracted the shared IPC, agent-core, and Copilot UI foundations.

## Current layout

```
qeda-agent-os/                 Electron desktop app (repo root)
├── src/                       Main, preload, renderer, shared UI
│   └── main/ipc/channels.ts   Thin re-export of `@qeda/ipc-contracts`
├── release/app/               Packaged app manifest + native modules
├── plugins/qeda-builder/      Workspace package (`@qeda/opencode-builder`)
├── packages/
│   ├── ipc-contracts/         `@qeda/ipc-contracts` — channel map, types, allowlist
│   ├── db-core/               `@qeda/db-core` skeleton (Phase 3+)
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
- `electron.vite.config.ts` bundles `@qeda/*` TypeScript and keeps those native modules external.
- Renderer code must not import Electron, Node, or `src/main/db`. IPC types stay on the contract surface.
- Preload `invoke` / `on` / `once` reject channel names that are not on `IPC_CHANNEL_ALLOWLIST`.
- A package may depend on another `@qeda/*` package. The desktop app may depend on packages.

## Phase 2 status

Completed:

- `packages/ipc-contracts` owns the domain-grouped `IpcChannels` map and allowlist. `src/main/ipc/channels.ts` is a re-export shim.
- `handleIpc` types `ipcMain.handle` against `IpcChannels` and is used by context diagnostics.
- `@qeda/agent-core` owns capability/approval policy, context budget/pruning, and usage normalization. Main-process files inject SQLite and registry lookups.
- `@qeda/copilot-ui` owns `CopilotShell`, `CopilotTokenBadge`, `useAgentChat`, and `useCopilotChat`. Focus, Studio, Trace, and Voiceover surfaces use the shared shell.

Remaining shims and caveats for Phase 3:

- `@qeda/ipc-contracts` still type-imports domain models from `src/` (`@/main/db`, `@/lib`, and similar). Those types move with `@qeda/db-core` and later system packages.
- `@qeda/copilot-ui` still renders through app UI primitives (`MessageList`, `PromptInput`, shadcn). Those stay in `src/` until a later UI package split.
- `@qeda/db-core` is still a skeleton.
- Some live IPC channels used by correspondence, voiceover, PTY, and title-card exporters are allowlisted but not yet declared on `IpcChannels`.
- `src/main/tools/capability.ts`, `approval-mode.ts`, `src/main/ai/context-*.ts`, `src/hooks/use-agent-chat.ts`, and the Copilot shell files remain as re-export shims.
- `vercel.json` stays in the repo with `"ignoreCommand": "exit 0"` so the connected Vercel project skips this Electron app instead of attempting a web deploy.

## Remaining phases

**Phase 3 — Extract domain systems.** Move cohesive product surfaces (for example terminal, studio, motion, trace) into `systems/*` with explicit package APIs. Move remaining DB schema/stores into `@qeda/db-core` so ipc-contracts can drop `src/` type imports.

**Phase 4 — Plugin and tooling isolation.** Make remaining plugins independently buildable workspace packages and point packaging/`extraResources` at their published outputs.

**Phase 5 — Relocate the desktop app.** Move the Electron app into an `apps/*` workspace package after the shared packages and systems no longer depend on root-relative `src/` paths.

Until Phase 5, keep using the root scripts: `bun run typecheck`, `bun run build`, `bun test`, `./verify.sh`, and `bun run build:opencode-plugin`.
