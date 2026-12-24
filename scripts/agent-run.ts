/**
 * scripts/agent-run.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Headless CLI for Qeda's in-app agents.
 *
 * Runs the real agent factory, instructions, tools, approval policy and SQLite
 * state in-process. No window, HTTP server, auth flow or external database.
 *
 * Usage: bun run agent:run -- "Your prompt"
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config as loadEnvFile } from 'dotenv';

const HELP = `
Qeda headless agent harness

Usage:
  bun run agent:run -- "<prompt>" [more prompts...] [options]

Prompts:
  "<prompt>"                One or more positional prompts run as sequential turns.
  -p, --prompt <text>       Add a prompt (repeatable). Order is preserved.

Agent & model:
  --agent <id>              chat (default), focus, studio, music, correspondence,
                            drafter, trace, presence, voiceover
  --model <provider/model>  Override the configured model, e.g. groq/openai/gpt-oss-120b
  --mode <mode>             Agent mode (chat: chat|research|notebook; studio: edit|showcase)
  --session <id>            Session id for chat persistence (default: generated)
  --context key=<id>        Repeatable: project=<id>, page=<id>, notebook=<id>, task=<id>
  --project <id>            Alias for --context project=<id>
  --document <id>           Document id for the drafter
  --take <id>               Studio take id
  --trace-project <id>      Trace project id
  --track-notes <text>      Voiceover track notes

Approvals (non-interactive):
  --approval <mode>         auto (default) | deny
                            The real policy still marks approval-gated tools, but
                            the harness answers automatically and records it.
                            No interactive approval prompt is used.
  --approve-tool <name>     Always approve this tool (comma list, repeatable)
  --deny-tool <name>        Always deny this tool (comma list, repeatable)

State & output:
  --state <dir>             App state directory (qeda.db, settings.json, files).
                            Default: fresh temp dir per run. Reuse a dir to
                            save/restore state across runs.
  --out <dir>               Artifact directory (trace.jsonl, state.json,
                            messages.json, artifacts/). Default: temp dir.
  --json                    Print events as JSONL on stdout (machine-readable)
  --reasoning               Include reasoning deltas in the event stream
  --max-requests <n>        Safety cap on requests per run (default 80)
  -h, --help                Show this help

Environment:
  Provider keys are read from .env.local, .env, then the OS environment.
  Stored Settings API keys cannot be decrypted headlessly; use env vars.
`;

interface ParsedArgs {
  help: boolean;
  prompts: string[];
  agent: string;
  model?: string;
  mode?: string;
  sessionId?: string;
  stateDir?: string;
  outDir?: string;
  approval: 'auto' | 'deny';
  approveTools: string[];
  denyTools: string[];
  json: boolean;
  reasoning: boolean;
  maxRequests?: number;
  context: {
    projectId?: string;
    pageId?: string;
    notebookId?: string;
    taskId?: string;
  };
  adapterInput: Record<string, unknown>;
}

function fail(message: string): never {
  console.error(`agent:run: ${message}\nRun with --help for usage.`);
  process.exit(2);
}

export function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    help: false,
    prompts: [],
    agent: 'chat',
    approval: 'auto',
    approveTools: [],
    denyTools: [],
    json: false,
    reasoning: false,
    context: {},
    adapterInput: {},
  };

  const nextValue = (index: number, flag: string): { value: string; index: number } => {
    const value = argv[index + 1];
    if (value === undefined) fail(`${flag} needs a value`);
    return { value, index: index + 1 };
  };

  for (let i = 0; i < argv.length; i += 1) {
    let arg = argv[i];
    if (arg === '--') continue;
    if (arg === '-h' || arg === '--help') {
      parsed.help = true;
      continue;
    }
    if (arg === '-p' || arg === '--prompt') {
      const next = nextValue(i, arg);
      parsed.prompts.push(next.value);
      i = next.index;
      continue;
    }
    if (arg === '--agent') {
      const next = nextValue(i, arg);
      parsed.agent = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--model') {
      const next = nextValue(i, arg);
      parsed.model = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--mode') {
      const next = nextValue(i, arg);
      parsed.mode = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--session') {
      const next = nextValue(i, arg);
      parsed.sessionId = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--state') {
      const next = nextValue(i, arg);
      parsed.stateDir = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--out') {
      const next = nextValue(i, arg);
      parsed.outDir = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--approval') {
      const next = nextValue(i, arg);
      if (next.value !== 'auto' && next.value !== 'deny') {
        fail('--approval must be auto or deny');
      }
      parsed.approval = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--approve-tool' || arg === '--deny-tool') {
      const next = nextValue(i, arg);
      const names = next.value.split(',').map((n) => n.trim()).filter(Boolean);
      (arg === '--approve-tool' ? parsed.approveTools : parsed.denyTools).push(...names);
      i = next.index;
      continue;
    }
    if (arg === '--json') {
      parsed.json = true;
      continue;
    }
    if (arg === '--reasoning') {
      parsed.reasoning = true;
      continue;
    }
    if (arg === '--max-requests') {
      const next = nextValue(i, arg);
      const n = Number(next.value);
      if (!Number.isInteger(n) || n < 1) fail('--max-requests must be a positive integer');
      parsed.maxRequests = n;
      i = next.index;
      continue;
    }
    if (arg === '--context') {
      const next = nextValue(i, arg);
      const [key, ...rest] = next.value.split('=');
      const value = rest.join('=');
      if (!key || !value) fail('--context expects key=<id>');
      if (key === 'project' || key === 'projectId') parsed.context.projectId = value;
      else if (key === 'page' || key === 'pageId') parsed.context.pageId = value;
      else if (key === 'notebook' || key === 'notebookId') parsed.context.notebookId = value;
      else if (key === 'task' || key === 'taskId') parsed.context.taskId = value;
      else fail(`unknown --context key "${key}" (use project, page, notebook or task)`);
      i = next.index;
      continue;
    }
    if (arg === '--project') {
      const next = nextValue(i, arg);
      parsed.context.projectId = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--page') {
      const next = nextValue(i, arg);
      parsed.context.pageId = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--notebook') {
      const next = nextValue(i, arg);
      parsed.context.notebookId = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--task') {
      const next = nextValue(i, arg);
      parsed.context.taskId = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--document') {
      const next = nextValue(i, arg);
      parsed.adapterInput.documentId = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--take') {
      const next = nextValue(i, arg);
      parsed.adapterInput.activeTakeId = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--trace-project') {
      const next = nextValue(i, arg);
      parsed.adapterInput.traceProjectId = next.value;
      i = next.index;
      continue;
    }
    if (arg === '--track-notes') {
      const next = nextValue(i, arg);
      parsed.adapterInput.trackNotes = next.value;
      i = next.index;
      continue;
    }
    if (arg.startsWith('-')) {
      fail(`unknown option ${arg}`);
    }
    parsed.prompts.push(arg);
  }

  return parsed;
}

function compactJson(value: unknown, max = 240): string {
  let text = '';
  try {
    text = JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function formatUsage(usage: unknown): string {
  if (!usage || typeof usage !== 'object') return 'n/a';
  const u = usage as Record<string, unknown>;
  const input =
    typeof u.inputTokens === 'number'
      ? u.inputTokens
      : (u.inputTokens as { total?: number } | undefined)?.total;
  const output =
    typeof u.outputTokens === 'number'
      ? u.outputTokens
      : (u.outputTokens as { total?: number } | undefined)?.total;
  return `in=${input ?? '?'} out=${output ?? '?'}`;
}

function createTimelinePrinter(json: boolean) {
  let atLineStart = true;
  let wroteTextThisRequest = false;

  const line = (text = ''): void => {
    if (!atLineStart) {
      process.stdout.write('\n');
      atLineStart = true;
    }
    process.stdout.write(`${text}\n`);
  };
  const writeText = (text: string): void => {
    if (!text) return;
    process.stdout.write(text);
    atLineStart = text.endsWith('\n');
    wroteTextThisRequest = true;
  };

  return (event: Record<string, unknown>): void => {
    if (json) {
      process.stdout.write(`${JSON.stringify(event)}\n`);
      return;
    }
    switch (event.type) {
      case 'run-start':
        line(
          `Qeda harness · agent=${event.agent} · model=${event.model} · state=${event.stateDir}`,
        );
        line(`output: ${event.outDir}`);
        break;
      case 'turn-start':
        line('');
        line(`▶ Turn ${event.turn}: ${event.prompt}`);
        wroteTextThisRequest = false;
        break;
      case 'request-start':
        line(
          `  [request ${event.request}] agent=${event.agent} model=${event.model} messages=${event.messageCount}`,
        );
        wroteTextThisRequest = false;
        break;
      case 'text-delta':
        writeText(String(event.text ?? ''));
        break;
      case 'reasoning-delta':
        line(`  [reasoning] ${String(event.text ?? '')}`);
        break;
      case 'tool-call':
        line(`  → ${event.toolName} ${compactJson(event.input)}`);
        break;
      case 'tool-result':
        line(`  ← ${event.toolName ?? event.toolCallId} ${compactJson(event.output)}`);
        break;
      case 'tool-error':
        line(`  ✖ ${event.toolName ?? event.toolCallId}: ${compactJson(event.error)}`);
        break;
      case 'tool-output-denied':
        line(`  ⊘ denied output for ${event.toolName ?? event.toolCallId}`);
        break;
      case 'tool-approval-request':
        line(
          `  ? approval ${event.automatic ? 'auto' : 'requested'} for ${event.toolName} ${compactJson(event.input)}`,
        );
        break;
      case 'approval-decision':
        line(
          `  ${event.approved ? '✓ approved' : '✗ denied'} ${event.toolName} (by ${event.decidedBy})`,
        );
        break;
      case 'state-change':
        line(
          `  ● state: ${(event.tables as Array<{ table: string; before: number; after: number }>)
            .map((t) => `${t.table} ${t.before}→${t.after}`)
            .join(', ')}`,
        );
        break;
      case 'agent-command':
        line(`  ↳ command ${compactJson(event.command)}`);
        break;
      case 'request-end':
        if (!wroteTextThisRequest && event.text) {
          line(String(event.text));
        }
        line(
          `  [request ${event.request} done] finish=${compactJson(event.finishReason)} tokens=${formatUsage(event.usage)}`,
        );
        wroteTextThisRequest = false;
        break;
      case 'error':
        line(`✖ error: ${event.message}`);
        break;
      case 'artifact-error':
        line(`! artifact error: ${event.message}`);
        break;
      case 'run-end':
        line('');
        if (event.ok) {
          line(`✔ done · turns=${event.turns} requests=${event.requests}`);
        } else {
          line(`✖ failed · turns=${event.turns} requests=${event.requests}`);
        }
        line(`  trace:    ${event.tracePath}`);
        if (event.artifacts) {
          const a = event.artifacts as Record<string, unknown>;
          line(`  state:    ${a.statePath}`);
          line(`  messages: ${a.messagesPath}`);
          line(`  files:    ${a.artifactsDir}`);
        }
        break;
      default:
        break;
    }
  };
}

async function main(): Promise<void> {
  // Load provider keys the same way src/main/env.ts does: process env wins,
  // then .env.local, then .env.
  for (const file of ['.env.local', '.env']) {
    loadEnvFile({
      path: path.join(process.cwd(), file),
      override: false,
      quiet: true,
    });
  }

  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(HELP);
    return;
  }
  if (args.prompts.length === 0) {
    fail('no prompt given');
  }

  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const stateDir = args.stateDir
    ? path.resolve(args.stateDir)
    : path.join(os.tmpdir(), 'qeda-agent-state', runId);
  const outDir = args.outDir
    ? path.resolve(args.outDir)
    : path.join(os.tmpdir(), 'qeda-agent-runs', runId);
  fs.mkdirSync(stateDir, { recursive: true });
  process.env.QEDA_HARNESS_USER_DATA = stateDir;

  // Import the harness only after the Electron shim plugin and env are ready.
  const harness = await import('../src/main/ai/harness/index.js');
  const provider = await import('../src/main/ai/provider.js');

  let target: { providerId: string; modelId: string } | undefined;
  if (args.model) {
    const slash = args.model.indexOf('/');
    if (slash <= 0 || slash === args.model.length - 1) {
      fail('--model expects provider/modelId, e.g. groq/openai/gpt-oss-120b');
    }
    target = {
      providerId: args.model.slice(0, slash),
      modelId: args.model.slice(slash + 1),
    };
  } else {
    const chain = await provider.resolveModelChain();
    if (chain.length === 0) {
      fail(
        'No model configured. Set a provider key in .env.local (see .env.example) or pass --model provider/modelId.',
      );
    }
    target = chain[0];
  }

  const printEvent = createTimelinePrinter(args.json);
  try {
    const result = await harness.runHarness({
      agent: args.agent,
      prompts: args.prompts,
      target,
      mode: args.mode,
      context: {
        projectId: args.context.projectId,
        pageId: args.context.pageId,
        notebookId: args.context.notebookId,
        taskId: args.context.taskId,
      },
      adapterInput: args.adapterInput,
      stateDir,
      outDir,
      approval: args.approval,
      approveTools: args.approveTools,
      denyTools: args.denyTools,
      sessionId: args.sessionId,
      showReasoning: args.reasoning,
      maxRequests: args.maxRequests,
      onEvent: printEvent,
    });
    if (args.json) {
      process.stderr.write(`\nArtifacts: ${result.outDir}\n`);
    }
  } catch (error) {
    if (args.json) {
      process.stderr.write(
        `${JSON.stringify({ type: 'cli-error', message: error instanceof Error ? error.message : String(error) })}\n`,
      );
    }
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
