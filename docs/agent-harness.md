# Headless agent harness

Run Qeda's real in-app agents from a terminal — no window, no HTTP server, no
separate agent implementation. The harness builds the real agent factory, uses
the real instructions and tools, applies the real approval policy, and reads and
writes the real SQLite state (`qeda.db`).

```bash
bun run agent:run -- "Create a task to test the harness"
bun run agent:run -- --help
```

## How it works

| Piece | Location |
| --- | --- |
| CLI | `scripts/agent-run.ts` |
| Bun tsconfig override (`electron` → shim) | `scripts/agent-harness/tsconfig.harness.json` |
| Headless `electron` shim | `src/main/ai/harness/electron-shim.ts` |
| Per-agent adapters | `src/main/ai/harness/adapters.ts` |
| Runner (messages, approvals, events, trace) | `src/main/ai/harness/runner.ts` |
| Trace sanitizer | `src/main/ai/harness/sanitize.ts` |
| State snapshots and artifacts | `src/main/ai/harness/state.ts` |
| Shared stream/approval folding | `src/lib/agent-stream.ts` |
| Chat persistence helper | `src/main/db/sessions.ts` (`saveSessionMessages`) |

The CLI runs under Bun. `tsconfig.harness.json` maps the `electron` module to
the headless shim. State paths (`app.getPath('userData')`) come from
`QEDA_HARNESS_USER_DATA`, so the real DB and settings code point at the state
directory you choose.

Every request builds a fresh agent from the current state snapshot and context,
mirroring a new renderer chat request. Stream chunks are folded into UIMessages
with `applyStreamPart` (the same helper the chat UI uses). Approval requests
rewrite the tool part with `applyApprovalResponse` and rebuild the agent with the
updated messages. Chat turns persist through `saveSessionMessages`.

## Agents

`--agent` picks the adapter:

| Adapter | Description |
| --- | --- |
| `chat` (default) | Core chat agent: Chat, Research, Notebook modes |
| `focus` | Focus / task copilot |
| `studio` | Studio copilot (take editing; `--mode showcase` for projects) |
| `music` | Music copilot; commands are recorded as `agent-command` events, not applied (no renderer) |
| `correspondence` | Correspondence copilot; never sends messages |
| `drafter` | Document drafter (`--document <id>`) |
| `trace` | NovaTrace copilot (`--trace-project <id>`) |
| `presence` | Presence copilot |
| `voiceover` | Studio voiceover copilot (`--track-notes`) |

Not exposed as adapters, because they are separate engines/entry points:

- **Terminal** — stateful goal loop with per-block IPC approval.
- **Motion / Model Builder** — need an in-memory Motion document and its command executor.
- **Builder** — runs the external OpenCode service or LocalBuilderSession.

## Options

```
Prompts:
  "<prompt>" ...            Positional prompts run as sequential turns
  -p, --prompt <text>       Repeatable prompt

Agent & model:
  --agent <id>              Adapter id (default: chat)
  --model <provider/model>  Override the configured model
  --mode <mode>             chat|research|notebook (chat), edit|showcase (studio)
  --session <id>            Chat session id (default: generated)
  --context key=<id>        project|page|notebook|task (repeatable)
  --project, --page, --notebook, --task <id>
  --document <id>  --take <id>  --trace-project <id>  --track-notes <text>

Approvals (non-interactive):
  --approval auto|deny       How the harness answers approval requests (default: auto)
  --approve-tool <name>     Comma list, repeatable
  --deny-tool <name>        Comma list, repeatable

State & output:
  --state <dir>             App state dir (reuse across runs to keep state)
  --out <dir>               Artifact dir (trace.jsonl, state.json, messages.json, artifacts/)
  --json                    Print events as JSONL on stdout
  --reasoning               Include reasoning deltas in events
  --max-requests <n>        Request budget per run (default 80)
  -h, --help
```

Provider keys are read from `.env.local`, `.env`, then the OS environment.
API keys stored in Settings (safeStorage) cannot be decrypted headlessly — use
environment variables for live runs.

The real tool policy still marks approval-gated tools, but the harness never asks a
human. It answers automatically and records each request and decision in the
trace. `--approval` selects the default answer (`auto` approves, `deny` refuses).
`--approve-tool` and `--deny-tool` override per tool name. This keeps automated
runs non-interactive while preserving the real policy path.

## Artifacts

Each run writes to `--out` (default: a temp directory under
`/tmp/qeda-agent-runs/`):

- `trace.jsonl` — one sanitized JSON event per line: `run-start`, `turn-start`,
  `request-start`, `text-delta`, `reasoning-delta`, `tool-call`, `tool-result`,
  `tool-error`, `tool-output-denied`, `tool-approval-request`,
  `approval-decision`, `state-change` (DB table row-count diffs), `plan-event`,
  `agent-command`, `finish-step`, `finish`, `request-end`, `error`, `run-end`.
- `state.json` — full database dump (binary cells base64-tagged), parsed
  settings, and a file listing from the state directory.
- `messages.json` — final UI messages.
- `artifacts/` — files generated under the state directory (graphics, project
  files, …) copied out so the run folder is self-contained.

Large strings, arrays, base64 and data URLs are truncated or omitted from the
trace and terminal timeline. Full rows remain in `state.json`.

## Failures and browser-only capabilities

- A provider stream error (an `error` chunk) is recorded and fails the run with a
  non-zero exit code; artifacts are still written.
- Browser-only Electron APIs in the shim (`BrowserWindow`, `clipboard`, `Tray`,
  `Notification`, dialogs, shell, OS keychain) throw an explicit
  “not available in the headless harness” error. `app.getPath` returns paths under
  the harness state directory; `safeStorage` reports unavailable.
- Tools that depend on the renderer (for example music playback commands) emit
  their request instead of pretending it happened.

## State across runs

`--state <dir>` reuses the same SQLite DB and files between invocations. Omitting
it creates a fresh temp state directory per run, so runs are isolated by default.

```bash
bun run agent:run -- --state ./tmp/state --out ./tmp/run1 -- "Create a task: buy milk"
bun run agent:run -- --state ./tmp/state --out ./tmp/run2 -- "What tasks are open?"
```

## Deterministic tests

```bash
bun run test:agent
```

The tests use `MockLanguageModelV4` from `ai/test` and `simulateReadableStream`
from `ai` — no network and no API keys. They cover text turns, real tool execution
and state changes, multi-turn history, approval deny/approve/callback, stream
errors, state persistence across runs, trace sanitization, and honest shim
failures.

The tests run under Bun (not Jest) because Jest maps `^ai$` to a mock module.
Jest ignores `scripts/agent-harness/` via `jest.config.js`.

## Adding an adapter

Add an entry to `ADAPTERS` in `src/main/ai/harness/adapters.ts` that builds the
real factory with options from `AdapterInput` and returns `{ agent, persist,
projectId, metadata }`. Use `--agent <id>`. Do not duplicate tool or prompt
logic in the adapter.
