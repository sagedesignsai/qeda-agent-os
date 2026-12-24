# Monorepo migration

Qeda is moving from a single Electron package to a Bun workspace. Phase 0 cleaned leftover boilerplate and a broken diagnostics IPC path. Phase 1 enables the workspace without moving runtime code.

## Current layout

```
qeda-agent-os/                 Electron desktop app (repo root)
├── src/                       Main, preload, renderer, shared UI
├── release/app/               Packaged app manifest + native modules
├── plugins/qeda-builder/      First workspace package (`@qeda/opencode-builder`)
├── packages/
│   ├── ipc-contracts/         `@qeda/ipc-contracts` skeleton
│   ├── db-core/               `@qeda/db-core` skeleton
│   ├── agent-core/            `@qeda/agent-core` skeleton
│   └── copilot-ui/            `@qeda/copilot-ui` skeleton
└── systems/                   Reserved for later domain systems
```

Root `package.json` workspaces:

```json
"workspaces": ["packages/*", "systems/*", "plugins/*"]
```

The Electron app stays at the repository root so `electron-vite`, `release/app`, and `verify.sh` keep working. `bunfig.toml` sets `install.linker = "hoisted"` so enabling workspaces does not switch the root install to isolated `node_modules`, which would hide transitive packages the app already imports.

## Package boundary rules

- Shared contracts and libraries live under `packages/*` and use `@qeda/*` names.
- Domain systems that are not yet extracted stay in `src/` until a later phase.
- Plugins live under `plugins/*`. `plugins/qeda-builder` is the first working workspace package.
- Native addons stay in `release/app/package.json` and `release/app/node_modules`: `better-sqlite3`, `sqlite-vec`, `node-pty`, `@nut-tree-fork/nut-js`, `music-tag-native`. Do not hoist them into the root workspace.
- `electron.vite.config.ts` bundles `@qeda/*` TypeScript and keeps those native modules external.
- Renderer code must not import Electron, Node, or `src/main/db`. IPC types stay on the contract surface.
- A package may depend on another `@qeda/*` package. The desktop app may depend on packages. Packages must not import from `src/` once code has moved.

## Remaining phases

**Phase 2 — Extract shared packages.** Move IPC contracts, DB schema/stores, agent runtime helpers, and copilot UI into the scaffolded packages. Keep behavior unchanged; update imports to `@qeda/*`.

**Phase 3 — Extract domain systems.** Move cohesive product surfaces (for example terminal, studio, motion, trace) into `systems/*` with explicit package APIs.

**Phase 4 — Plugin and tooling isolation.** Make remaining plugins independently buildable workspace packages and point packaging/`extraResources` at their published outputs.

**Phase 5 — Relocate the desktop app.** Move the Electron app into an `apps/*` workspace package after the shared packages and systems no longer depend on root-relative `src/` paths.

Until Phase 5, keep using the root scripts: `bun run typecheck`, `bun run build`, `bun test`, `./verify.sh`, and `bun run build:opencode-plugin`.
