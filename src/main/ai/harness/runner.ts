/**
 * main/ai/harness/runner.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Headless runner for Qeda's in-app agents.
 *
 * Runs the real agent factory, real instructions, real tools, real approval
 * policy and real SQLite state, one fresh request at a time — the same boundary
 * the app creates when the renderer sends a new chat turn. No HTTP server, no
 * Electron window and no parallel reimplementation.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import type { LanguageModel, UIMessage } from 'ai';
import { prepareModelMessages } from '../messages';
import {
  applyStreamPart,
  applyApprovalResponse,
  type StreamPart,
} from '../../../lib/agent-stream';
import { normalizeApprovalMode, setApprovalMode } from '../../tools/approval-mode';
import { getSettings, resetSettingsCache } from '../settings';
import { closeDb, getDb } from '../../db/client';
import { ensureSession, saveSessionMessages } from '../../db/sessions';
import { captureUsage } from '../usage-capture';
import type { ModelTarget } from '../fallback';
import { getAdapter, type AdapterInput, type PreparedAgent } from './adapters';
import { sanitizeValue } from './sanitize';
import {
  dbTableCounts,
  diffTableCounts,
  writeRunArtifacts,
} from './state';

export interface ApprovalRequestInfo {
  approvalId: string;
  toolCallId: string;
  toolName: string;
  input?: unknown;
}

export type ApprovalDecision =
  | { approved: boolean; decidedBy?: string; reason?: string }
  | boolean;

export type HarnessApprovalOption =
  | 'auto'
  | 'deny'
  | ((request: ApprovalRequestInfo) => ApprovalDecision | Promise<ApprovalDecision>);

export interface HarnessRunOptions {
  /** Adapter id: chat (default), focus, studio, music, correspondence, drafter, trace, presence, voiceover. */
  agent?: string;
  prompts: string[];
  target?: ModelTarget;
  /** Injected deterministic model (chat adapter only). */
  model?: LanguageModel;
  mode?: string;
  context?: AdapterInput['context'];
  stateDir: string;
  outDir: string;
  approval?: HarnessApprovalOption;
  approveTools?: string[];
  denyTools?: string[];
  sessionId?: string;
  showReasoning?: boolean;
  maxRequests?: number;
  writeArtifacts?: boolean;
  onEvent?: (event: HarnessEvent) => void;
  adapterInput?: Partial<AdapterInput>;
}

export interface HarnessEvent {
  ts: string;
  type: string;
  [key: string]: unknown;
}

export interface HarnessRunResult {
  ok: boolean;
  agent: string;
  sessionId: string;
  turns: number;
  requests: number;
  finalText: string;
  messages: UIMessage[];
  events: HarnessEvent[];
  outDir: string;
  tracePath: string;
  statePath?: string;
  messagesPath?: string;
  artifactsDir?: string;
  artifactFiles?: string[];
  error?: string;
}

const DEFAULT_MAX_REQUESTS = 80;

let lastStateDir: string | null = null;

/**
 * Point the real state stores at `stateDir`. Changing directories closes the
 * open database and drops the settings cache so the next read uses the new
 * files, exactly like a fresh app launch.
 */
export function setHarnessStateDir(stateDir: string): void {
  const resolved = path.resolve(stateDir);
  fs.mkdirSync(resolved, { recursive: true });
  if (lastStateDir !== null && lastStateDir !== resolved) {
    try {
      closeDb();
    } catch {
      // database may not have been opened yet
    }
  }
  process.env.QEDA_HARNESS_USER_DATA = resolved;
  if (lastStateDir !== resolved) {
    resetSettingsCache();
    lastStateDir = resolved;
  }
  // Seed the process-wide approval mode from settings, as main.ts does at
  // startup. The policy still reads it lazily on every tool call.
  setApprovalMode(normalizeApprovalMode(getSettings().approvalMode));
}

function toolPartFor(messages: UIMessage[], toolCallId: string | undefined) {
  if (!toolCallId) return undefined;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role !== 'assistant' || !Array.isArray(msg.parts)) continue;
    for (const part of msg.parts as Array<Record<string, unknown>>) {
      if (typeof part.type === 'string' && part.type.startsWith('tool-') && part.toolCallId === toolCallId) {
        return part;
      }
    }
  }
  return undefined;
}

function decisionFromOptions(
  request: ApprovalRequestInfo,
  options: RunContext,
): Promise<{ approved: boolean; decidedBy: string; reason?: string }> | { approved: boolean; decidedBy: string; reason?: string } {
  const deny = new Set(options.denyTools ?? []);
  const allow = new Set(options.approveTools ?? []);
  if (deny.has(request.toolName)) {
    return { approved: false, decidedBy: 'cli-deny-list', reason: 'denied by --deny-tool' };
  }
  if (allow.has(request.toolName)) {
    return { approved: true, decidedBy: 'cli-approve-list', reason: 'approved by --approve-tool' };
  }
  const approval = options.approval ?? 'auto';
  if (approval === 'auto') {
    return { approved: true, decidedBy: 'auto' };
  }
  if (approval === 'deny') {
    return { approved: false, decidedBy: 'deny' };
  }
  if (typeof approval !== 'function') {
    throw new Error(`Unknown approval mode: ${String(approval)}`);
  }
  return Promise.resolve(approval(request)).then((result) =>
    typeof result === 'boolean'
      ? { approved: result, decidedBy: 'custom' }
      : {
          approved: result.approved,
          decidedBy: result.decidedBy ?? 'custom',
          reason: result.reason,
        },
  );
}

interface RunContext extends HarnessRunOptions {
  emit: (event: Omit<HarnessEvent, 'ts'>) => void;
}

function appendTrace(tracePath: string, event: HarnessEvent): void {
  try {
    fs.appendFileSync(tracePath, `${JSON.stringify(sanitizeValue(event))}\n`, 'utf8');
  } catch {
    // trace persistence is best-effort; the readable timeline still prints
  }
}

export async function runHarness(options: HarnessRunOptions): Promise<HarnessRunResult> {
  if (!options.prompts || options.prompts.length === 0) {
    throw new Error('At least one prompt is required.');
  }
  if (!options.stateDir || !options.outDir) {
    throw new Error('stateDir and outDir are required.');
  }

  const agentId = options.agent ?? 'chat';
  const adapter = getAdapter(agentId);
  setHarnessStateDir(options.stateDir);
  getDb();

  const outDir = path.resolve(options.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const tracePath = path.join(outDir, 'trace.jsonl');
  fs.writeFileSync(tracePath, '', 'utf8');

  const sessionId =
    options.sessionId ?? `harness-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  // Production creates the session row before streaming (usage capture has a
  // foreign key to sessions). Do the same before the first request.
  ensureSession(
    sessionId,
    options.prompts[0]?.slice(0, 60)?.trim() || 'Harness run',
    options.context?.projectId ?? null,
  );
  const events: HarnessEvent[] = [];

  const emit = (event: Omit<HarnessEvent, 'ts'>): void => {
    const full = { ts: new Date().toISOString(), ...event } as HarnessEvent;
    events.push(full);
    appendTrace(tracePath, full);
    options.onEvent?.(full);
  };

  const runOptions: RunContext = { ...options, emit };
  const maxRequests = options.maxRequests ?? DEFAULT_MAX_REQUESTS;
  const messages: UIMessage[] = [];
  const adapterInput: AdapterInput = {
    target: options.target,
    model: options.model,
    context: options.context,
    mode: options.mode,
    ...options.adapterInput,
  };
  if (!adapterInput.onCommand) {
    adapterInput.onCommand = (command) => {
      emit({ type: 'agent-command', agent: agentId, command: sanitizeValue(command) });
    };
  }
  if (!adapterInput.broadcastChanged) {
    adapterInput.broadcastChanged = () => {};
  }

  const settings = getSettings();
  const modelLabel = options.target
    ? `${options.target.providerId}/${options.target.modelId}`
    : options.model
      ? 'injected-model'
      : `${settings.activeProvider}/${settings.activeModel}`;

  emit({
    type: 'run-start',
    agent: agentId,
    adapterDescription: adapter.description,
    model: modelLabel,
    mode: options.mode ?? null,
    prompts: options.prompts.length,
    stateDir: path.resolve(options.stateDir),
    outDir,
    sessionId,
  });

  let turns = 0;
  let requests = 0;
  let finalText = '';
  let lastTextByRequest = '';
  let lastMeta: PreparedAgent | undefined;
  let lastTableCounts = dbTableCounts();
  let ok = false;
  let errorMessage: string | undefined;
  let artifacts: ReturnType<typeof writeRunArtifacts> | undefined;

  try {
    for (const prompt of options.prompts) {
      turns += 1;
      emit({ type: 'turn-start', turn: turns, prompt });
      messages.push({
        id: crypto.randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: prompt }],
      });

      let approvalRounds = 0;
      for (;;) {
        requests += 1;
        if (requests > maxRequests) {
          throw new Error(
            `Harness request budget exceeded (${maxRequests}). Increase maxRequests if this turn is expected to be long.`,
          );
        }

        // Rebuild the agent for every request so it carries the fresh state
        // snapshot/context — the same boundary as a new renderer chat request.
        const prepared = await adapter.prepare(adapterInput, messages);
        lastMeta = prepared;
        emit({
          type: 'request-start',
          request: requests,
          turn: turns,
          agent: agentId,
          model: modelLabel,
          messageCount: messages.length,
          metadata: sanitizeValue(prepared.metadata ?? {}),
        });

        const agent = prepared.agent;
        // Mirror agent-chat.ts: reset the plan manager and forward its events
        // on each new request.
        const planManager = (agent as unknown as {
          planManager?: {
            reset?: () => void;
            setEmit?: (emit: (event: unknown) => void) => void;
          };
        }).planManager;
        if (planManager) {
          planManager.reset?.();
          planManager.setEmit?.((event) => {
            emit({ type: 'plan-event', request: requests, event: sanitizeValue(event) });
          });
        }
        const modelMessages = await prepareModelMessages(messages);
        const result = await (agent as unknown as {
          stream: (args: { messages: typeof modelMessages }) => Promise<{
            fullStream: AsyncIterable<Record<string, unknown>>;
            usage?: unknown;
          }>;
        }).stream({ messages: modelMessages });

        const pendingApprovals: ApprovalRequestInfo[] = [];
        let requestText = '';
        let finishReason: unknown;
        let chunkUsage: unknown;
        let streamError: unknown;

        for await (const chunk of result.fullStream) {
          const type = String(chunk?.type ?? '');

          if (type === 'error') {
            streamError =
              chunk.error ??
              new Error(String(chunk.errorText ?? 'The model stream reported an error.'));
            break;
          }

          // Fold the chunk into the message list with the same helper the UI uses.
          messages.splice(
            0,
            messages.length,
            ...applyStreamPart(messages, chunk as unknown as StreamPart),
          );

          switch (type) {
            case 'text-delta': {
              const text = String(chunk.text ?? chunk.delta ?? '');
              requestText += text;
              emit({ type: 'text-delta', request: requests, text });
              break;
            }
            case 'reasoning-delta': {
              if (options.showReasoning) {
                emit({
                  type: 'reasoning-delta',
                  request: requests,
                  text: String(chunk.text ?? chunk.delta ?? ''),
                });
              }
              break;
            }
            case 'tool-call': {
              emit({
                type: 'tool-call',
                request: requests,
                toolCallId: chunk.toolCallId,
                toolName: chunk.toolName,
                input: sanitizeValue(chunk.input),
              });
              break;
            }
            case 'tool-result': {
              emit({
                type: 'tool-result',
                request: requests,
                toolCallId: chunk.toolCallId,
                toolName: chunk.toolName,
                output: sanitizeValue(chunk.output),
              });
              const after = dbTableCounts();
              const changes = diffTableCounts(lastTableCounts, after);
              if (changes.length > 0) {
                emit({
                  type: 'state-change',
                  request: requests,
                  toolName: chunk.toolName,
                  tables: changes,
                });
              }
              lastTableCounts = after;
              break;
            }
            case 'tool-error': {
              emit({
                type: 'tool-error',
                request: requests,
                toolCallId: chunk.toolCallId,
                toolName: chunk.toolName,
                error: sanitizeValue(
                  chunk.errorText ?? chunk.error ?? 'Tool execution failed',
                ),
              });
              break;
            }
            case 'tool-output-denied': {
              emit({
                type: 'tool-output-denied',
                request: requests,
                toolCallId: chunk.toolCallId,
                toolName: chunk.toolName,
              });
              break;
            }
            case 'tool-approval-request': {
              const toolCall = chunk.toolCall as
                | { toolCallId?: string; toolName?: string; input?: unknown }
                | undefined;
              const toolCallId = toolCall?.toolCallId ?? (chunk.toolCallId as string | undefined);
              const part = toolPartFor(messages, toolCallId);
              const toolName = String(
                toolCall?.toolName ?? part?.toolName ?? 'unknown',
              );
              const input = toolCall?.input ?? part?.input;
              const isAutomatic = Boolean(chunk.isAutomatic);
              emit({
                type: 'tool-approval-request',
                request: requests,
                approvalId: chunk.approvalId,
                toolCallId,
                toolName,
                input: sanitizeValue(input),
                automatic: isAutomatic,
                reason: chunk.reason ?? null,
              });
              if (!isAutomatic) {
                pendingApprovals.push({
                  approvalId: String(chunk.approvalId ?? ''),
                  toolCallId: String(toolCallId ?? ''),
                  toolName,
                  input,
                });
              }
              break;
            }
            case 'finish-step': {
              emit({
                type: 'finish-step',
                request: requests,
                finishReason: sanitizeValue(chunk.finishReason),
                usage: sanitizeValue(chunk.usage ?? chunk.totalUsage),
              });
              break;
            }
            case 'finish': {
              finishReason = chunk.finishReason ?? finishReason;
              chunkUsage = chunk.totalUsage ?? chunk.usage ?? chunkUsage;
              emit({
                type: 'finish',
                request: requests,
                finishReason: sanitizeValue(finishReason),
                usage: sanitizeValue(chunkUsage),
              });
              break;
            }
            default:
              break;
          }
        }

        if (streamError) throw streamError;

        let resultUsage = result.usage;
        if (resultUsage && typeof (resultUsage as PromiseLike<unknown>).then === 'function') {
          resultUsage = await resultUsage;
        }
        const effectiveUsage = resultUsage ?? chunkUsage;

        lastTextByRequest = requestText;
        if (requestText.trim()) finalText = requestText;

        // Capture usage exactly like the chat IPC handler does.
        if (
          effectiveUsage &&
          typeof effectiveUsage === 'object' &&
          typeof (effectiveUsage as { inputTokens?: unknown }).inputTokens === 'number'
        ) {
          try {
            captureUsage(getDb(), {
              sessionId,
              turnNumber: messages.length,
              provider: options.target?.providerId ?? settings.activeProvider,
              model: options.target?.modelId ?? settings.activeModel,
              usage: effectiveUsage as {
                inputTokens?: number;
                outputTokens?: number;
                totalTokens?: number;
              },
              agentName: agentId,
            });
          } catch {
            // Token usage storage is best-effort observability.
          }
        }

        emit({
          type: 'request-end',
          request: requests,
          turn: turns,
          finishReason: sanitizeValue(finishReason),
          usage: sanitizeValue(effectiveUsage),
          text: sanitizeValue(requestText),
        });

        if (pendingApprovals.length === 0) break;

        for (const pending of pendingApprovals) {
          const decision = await decisionFromOptions(pending, runOptions);
          emit({
            type: 'approval-decision',
            request: requests,
            approvalId: pending.approvalId,
            toolCallId: pending.toolCallId,
            toolName: pending.toolName,
            input: sanitizeValue(pending.input),
            approved: decision.approved,
            decidedBy: decision.decidedBy,
            reason: decision.reason ?? null,
          });
          messages.splice(
            0,
            messages.length,
            ...applyApprovalResponse(messages, {
              approvalId: pending.approvalId,
              toolCallId: pending.toolCallId,
              approved: decision.approved,
            }),
          );
        }

        approvalRounds += 1;
        if (approvalRounds > 40) {
          throw new Error('Too many approval rounds in one turn; stopping.');
        }
        // Loop: rebuild the agent with the updated message history (approval
        // response), exactly like useAgentChat re-invoking the IPC handler.
      }

      if (lastMeta?.persist) {
        saveSessionMessages({
          sessionId,
          messages,
          projectId: lastMeta.projectId ?? null,
        });
      }
    }

    ok = true;
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : String(error);
    emit({ type: 'error', message: errorMessage });
  } finally {
    // Persist whatever state exists even after a failed run.
    if (options.writeArtifacts !== false) {
      try {
        artifacts = writeRunArtifacts({
          stateDir: options.stateDir,
          outDir,
          messages,
          sessionId,
        });
      } catch (artifactError) {
        emit({
          type: 'artifact-error',
          message:
            artifactError instanceof Error ? artifactError.message : String(artifactError),
        });
      }
    }
    emit({
      type: 'run-end',
      ok,
      agent: agentId,
      sessionId,
      turns,
      requests,
      finalText: sanitizeValue(finalText),
      lastRequestText: sanitizeValue(lastTextByRequest),
      stateDir: path.resolve(options.stateDir),
      outDir,
      tracePath,
      error: errorMessage ?? null,
      artifacts: artifacts
        ? {
            statePath: artifacts.statePath,
            messagesPath: artifacts.messagesPath,
            artifactsDir: artifacts.artifactsDir,
            artifactFiles: artifacts.artifactFiles,
          }
        : null,
    });
  }

  const summary: HarnessRunResult = {
    ok,
    agent: agentId,
    sessionId,
    turns,
    requests,
    finalText,
    messages,
    events,
    outDir,
    tracePath,
    statePath: artifacts?.statePath,
    messagesPath: artifacts?.messagesPath,
    artifactsDir: artifacts?.artifactsDir,
    artifactFiles: artifacts?.artifactFiles,
    error: errorMessage,
  };

  if (!ok) {
    throw Object.assign(
      new Error(errorMessage ?? 'Harness run failed.'),
      { run: summary },
    );
  }

  return summary;
}
