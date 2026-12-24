# Qeda Agent OS — Monorepo Migration Handoff

> **Target audience:** Coding agents continuing the monorepo migration on `sagedesignsai/qeda-agent-os` (active branch: `main-synced`).
> **Companion reference:** See `docs/MONOREPO_MIGRATION.md` for the detailed file-by-file shim inventory and per-phase sharing maps.

---

## 1. What We Are Doing

We are incrementally refactoring `qeda-agent-os` from a single monolithic Electron application into a **Bun workspaces monorepo** organized into four clean layers:

```
qeda-agent-os/                  Electron desktop host (stays at repo root until Phase 5)
├── src/                        Electron main, preload, renderer shell, host DI adapters, shims
├── release/app/                Packaged Electron manifest + native addons
├── packages/                   Shared, runtime-agnostic @qeda/* libraries
│   ├── ipc-contracts/          @qeda/ipc-contracts — domain-split IPC channels, types, allowlist
│   ├── db-core/                @qeda/db-core — modular SQLite DDL (64 migrations + FTS5 + vec)
│   ├── agent-core/             @qeda/agent-core — policies, context pruning, ACP, plans, subagent, process
│   ├── copilot-ui/             @qeda/copilot-ui — CopilotShell, token badge, shared copilot/IPC hooks
│   ├── media-core/             @qeda/media-core — shared renderer AudioContext helpers
│   └── ui/                     @qeda/ui — shadcn primitives, ai-elements, PlanPanel, PromptCapsule, gizmo, ColorField
├── systems/                    Isolated vertical domain systems (@qeda/system-*)
│   ├── builder/                @qeda/system-builder — coding Builder, OpenCode, ACP, E2B sandbox
│   ├── studio/                 @qeda/system-studio — Showcase Studio recorder, timeline, canvas, export, voiceover
│   └── motion/                 @qeda/system-motion — 3D Motion, Worldbuilder, 3D Model Builder / Architect, Blender
└── plugins/
    └── qeda-builder/           @qeda/opencode-builder — OpenCode plugin
```

Every phase lands as a **mergeable, green PR into `main-synced`** with compatibility shims in `src/` so the desktop app never breaks mid-migration.

### Completed & Merged on `main-synced`

| Phase | PR / Commit | Scope |
| --- | --- | --- |
| **Phases 0–3** | [PR #10](https://github.com/sagedesignsai/qeda-agent-os/pull/10) (`e29e75f`) | Repo hygiene & diagnostics fix, Bun workspaces (`bunfig.toml` hoisted linker), `@qeda/ipc-contracts` + preload allowlist, `@qeda/agent-core`, `@qeda/copilot-ui`, `@qeda/db-core` (64 domain-split migrations + FTS5 + `CREATE_EMBEDDINGS`). |
| **Phase 4a** | [PR #11](https://github.com/sagedesignsai/qeda-agent-os/pull/11) (`5c7fcd9`) | Created `@qeda/ui`; lifted shared Builder/ACP/Plan/headless-terminal logic into `packages/*`; extracted `@qeda/system-builder` with `src/main/builder-host.ts` DI and boundary test. |
| **Phase 4b** | [PR #12](https://github.com/sagedesignsai/qeda-agent-os/pull/12) (`c274e56`) | Created `@qeda/media-core`; lifted Studio/Motion/Trace/TTS contracts, copilot hooks, UI primitives, and subagent helper into `packages/*`; extracted `@qeda/system-studio` with `src/main/studio-host.ts`, `src/renderer/studio-renderer-host.ts`, and `src/renderer/studio-motion-backend.ts`. |
| **Phase 4c** | [PR #13](https://github.com/sagedesignsai/qeda-agent-os/pull/13) (`fdffb14`) | Lifted Motion/Worldbuilder/export IPC contracts and `ColorField` into `packages/*`; extracted `@qeda/system-motion` (3D Motion, Worldbuilder, 3D Model Builder / Architect, Blender live/headless) with `src/main/motion-host.ts` and `src/renderer/motion-renderer-host.ts`. |

---

## 2. Why We Are Doing It

Qeda has evolved into an agent OS hosting many distinct vertical systems (Builder, Studio, Motion, Trace, Terminal, Music, Workspace, Documents/PDF, Chat/Focus), each with its own AI agents, copilots, tools, IPC channels, DB tables, and renderer surfaces.

Keeping everything in one flat `src/` tree created five compounding problems:
1. **Hidden cross-system coupling:** Systems imported each other's internals directly (e.g., Studio reaching into Motion, Trace, and Builder), making refactors risky and hard to reason about.
2. **Duplicated AI/Copilot/IPC plumbing:** Every system re-implemented IPC wiring, copilot shells, plan panels, and agent policies instead of sharing tested foundations.
3. **Unenforced Electron & native boundaries:** Renderer, pure domain logic, and native Node/Electron bindings (`better-sqlite3`, `sqlite-vec`, `node-pty`, `music-tag-native`, `@nut-tree-fork/nut-js`) were interleaved.
4. **Slow, noisy test feedback:** You could not isolate a system's contract or verify that a change in one vertical didn't leak into another.
5. **No path to cross-surface reuse:** Companion repos (`qeda-web`, `qeda-dev-cli`) couldn't share contracts, agent-core, or UI primitives with desktop.

Extracting shared primitives into `packages/*` and isolating each domain into `systems/*` behind typed host DI solves all five without requiring a big-bang rewrite.

---

## 3. How We Are Doing It

### Non-Negotiable Architecture Rules

1. **Strict one-way dependency graph:**
   ```
   src/ (Electron desktop host)  ──▶  systems/* (@qeda/system-*)  ──▶  packages/* (@qeda/*)
   ```
   - `packages/*` may depend only on other `packages/*` and standard npm dependencies.
   - `systems/*` may depend only on `packages/*` and standard npm dependencies.
   - **Zero `src/` imports** inside `systems/*` or `packages/*` (for every newly touched/extracted surface).
   - **Zero cross-system imports** — `systems/A` must NEVER import `systems/B`. Cross-system collaboration happens either through shared types/helpers in `packages/*` or via desktop host composition in `src/main/*-host.ts` and `src/renderer/*-host.ts`.
2. **Zero Electron or native addon imports inside `packages/*` or `systems/*`:**
   - Native modules stay external in `release/app/package.json` (`better-sqlite3`, `sqlite-vec`, `node-pty`, `@nut-tree-fork/nut-js`, `music-tag-native`). Do **not** hoist them or import them in `packages/*` or `systems/*`.
   - Pass DB handles, `ipcMain`, app paths, `shell`, dialogs, settings, model resolution, and native bridges into systems through typed host adapters (`bind<System>Host(...)` in `src/main/<name>-host.ts`).
3. **Keep `vercel.json` untouched:**
   - `vercel.json` in the repo root contains `"ignoreCommand": "exit 0"` so the connected Vercel GitHub check skips web deploys on PRs. Never delete or modify it.
4. **Preserve `bunfig.toml` hoisted linker:**
   - `bunfig.toml` sets `install.linker = "hoisted"` so `electron-vite` and `release/app` keep resolving dependencies as expected.
5. **Preserve SQLite migration order:**
   - `@qeda/db-core` composes `MIGRATION_STATEMENTS` in exact original order (currently 64 statements, plus FTS5 `pages_fts` and `CREATE_EMBEDDINGS`). Verify with `./verify.sh`.

### Standard Playbook for Extracting Each Remaining System

For every system (`trace`, `terminal`, `music`, `workspace`, etc.), follow these exact steps:

1. **Audit first (before moving any file):**
   - Inventory all main services, DB stores, AI agents/tools/policies, IPC handlers, preload channels, renderer pages/components/hooks/stores, and tests belonging to the system.
   - Map every file shared with *any* other system (extracted or unextracted) and every adjacent file that actually belongs to a different system (e.g., Settings chrome, `qeda-media://` desktop protocol adapters, or another vertical).
2. **Lift shared cross-system logic into `packages/*` first:**
   - IPC types & channel declarations → `@qeda/ipc-contracts`
   - Agent policies, tools, runtimes, process helpers → `@qeda/agent-core`
   - Copilot shells & shared copilot hooks → `@qeda/copilot-ui`
   - Reusable UI primitives → `@qeda/ui`
   - Shared audio/media helpers → `@qeda/media-core`
   - DB DDL → `@qeda/db-core`
3. **Create `systems/<name>` (`@qeda/system-<name>`):**
   - Mirror `systems/builder`, `systems/studio`, and `systems/motion` (`package.json` with `exports` for `.`, `./main`, `./renderer`, plus `tsconfig.json`).
   - Add `"@qeda/system-<name>": "workspace:*"` to root `package.json` and wire `tsconfig.json` / `electron.vite.config.ts` / Jest `moduleNameMapper` as done for existing systems.
   - Create `src/main/<name>-host.ts` (and `src/renderer/<name>-renderer-host.ts` if renderer DI is needed).
4. **Leave thin compatibility shims in `src/`:**
   - Re-export moved modules at their old `src/` paths where unextracted systems or legacy tests still import them, and record every shim and deferred item in `docs/MONOREPO_MIGRATION.md`.
5. **Add a boundary test:**
   - Create `src/__tests__/system-<name>-boundary.test.ts` (mirroring `system-builder-boundary.test.ts`, `system-studio-boundary.test.ts`, `system-motion-boundary.test.ts`) asserting zero `src/`, Electron, native addon, or cross-system imports, and verifying manifest exports.
6. **Verify before opening a PR against `main-synced`:**
   - `bun install` (if workspace packages changed)
   - `bun run typecheck` — must introduce **0 new errors** (there are 3 known pre-existing errors in `src/renderer/pages/Chat.tsx`; leave unrelated `Chat.tsx` errors untouched unless explicitly tasked).
   - `bun run build` — **must run before Jest** (`bun run test` runs Jest, not `bun test`).
   - Schema verification from `./verify.sh` (`MIGRATION_STATEMENTS` OK, 64 entries).
   - Run targeted Jest suites: all suites for the extracted system, all `system-*-boundary.test.ts` suites, and affected IPC/DB/copilot/cross-system suites. *(Note: full `bun run test` has pre-existing unrelated failures on `main-synced` such as missing local GLBs, Worldbuilder fixture/endpoint mismatches, and Three.js ESM issues—always compare against `main-synced` and report exact pass/fail counts.)*

---

## 4. What Is Left To Do

### Phase 4d — Extract `systems/trace` (`@qeda/system-trace`)
- **Scope:** 2D vector motion / Trace editor, Trace projects & stores, Trace elements/filters/tools/copilots, `trace:*` IPC handlers, and the `nova-trace-2d-vector-motion` channel map.
- **Key cross-system relations to handle cleanly:**
  - Unify Trace element types: `@qeda/ipc-contracts` currently holds a copy of `src/lib/trace/elements/**` types so Studio could compile without importing `src/`. Make `@qeda/ipc-contracts` the single source of truth.
  - Wire Studio's Trace SVG frame backend cleanly through desktop host composition (`src/renderer/studio-renderer-host.ts`) so `systems/studio` and `systems/trace` stay decoupled.
  - Keep `TraceTransformGizmo` and gizmo geometry in `@qeda/ui`.

### Phase 4e — Extract `systems/terminal` (`@qeda/system-terminal`)
- **Scope:** Agentic terminal pages/UI (xterm), terminal sessions/stores, terminal tools/copilots, PTY ACP manager, and terminal IPC handlers.
- **Key cross-system relations to handle cleanly:**
  - Reuse the ACP client runtime, `PlanManager`, shell env, and headless `TerminalService` already lifted into `@qeda/agent-core`.
  - Keep `node-pty` strictly in Electron main and inject PTY lifecycle via `src/main/terminal-host.ts`.
  - Declare any allowlisted-but-undeclared PTY IPC channels on `IpcChannels` in `@qeda/ipc-contracts`.

### Phase 4f — Extract `systems/music` (`@qeda/system-music`)
- **Scope:** Music library, player, metadata/tagging workflows, playlists/stores, music copilot/tools, and `music:*` IPC.
- **Key cross-system relations to handle cleanly:**
  - Reuse `@qeda/media-core` for shared renderer `AudioContext` helpers.
  - Keep `music-tag-native` and the `qeda-media://` Music protocol adapter in Electron main, injected via `src/main/music-host.ts`.

### Phase 4g — Extract `systems/workspace` (`@qeda/system-workspace`) & Remaining Verticals
- **Scope:** Workspace, Projects, Tasks, Correspondence, Document Studio / PDF (`src/lib/pdf-studio/**`), and Chat/Focus cleanup.
- **Key cross-system relations to handle cleanly:**
  - Lift `MessageList`, `use-agent-chat` stream helpers, and `use-offline-ai` (or typed adapters) so `@qeda/copilot-ui` has **zero** remaining imports from `src/`.
  - Lift remaining unextracted domain types (Settings, Projects, Workspace, Correspondence, Chat) so `@qeda/ipc-contracts` has **zero** remaining type-imports from `src/`.
  - Declare remaining allowlisted IPC channels (correspondence, voiceover, title-card exporters) on `IpcChannels`.

### Phase 4h — Shim Removal & Test Hygiene
- Migrate remaining `src/` call sites to import directly from `@qeda/*` and delete the compatibility re-export shims listed in `docs/MONOREPO_MIGRATION.md`.
- Clean up the Worldbuilder UI canvas-mock gaps noted in PR #13 and (if scoped) the 3 pre-existing `src/renderer/pages/Chat.tsx` type errors.

### Phase 5 — Relocate Desktop Shell to `apps/desktop`
- Once `packages/*` and `systems/*` have zero dependencies on root-relative `src/` paths, move the thin Electron desktop shell (`src/`, `electron.vite.config.ts`, `release/app/`) into `apps/desktop` and add `"apps/*"` to root `workspaces`.

### Phase 6 (Optional) — Cross-Repo Package Sharing
- Evaluate sharing `@qeda/ipc-contracts`, `@qeda/agent-core`, `@qeda/copilot-ui`, and `@qeda/ui` with `sagedesignsai/qeda-web` and `sagedesignsai/qeda-dev-cli`.

---

## Quick Orientation for the Next Agent

- **Base branch:** `main-synced` (do not branch from `main`, which lags behind).
- **Package manager:** Bun (`bun >= 1.0.0`).
- **Reference implementations to mirror:**
  - `systems/builder` + `src/main/builder-host.ts` + `src/__tests__/system-builder-boundary.test.ts`
  - `systems/studio` + `src/main/studio-host.ts` + `src/renderer/studio-renderer-host.ts` + `src/__tests__/system-studio-boundary.test.ts`
  - `systems/motion` + `src/main/motion-host.ts` + `src/renderer/motion-renderer-host.ts` + `src/__tests__/system-motion-boundary.test.ts`
- **Next recommended PR:** Phase 4d (`systems/trace` / `@qeda/system-trace`).
