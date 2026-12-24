/**
 * main/ai/tool-output-guard.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Global tool-output size guard for ToolLoopAgent tool maps.
 *
 * Wraps each tool's `toModelOutput` so that:
 *   • Callers / UI still receive the full `execute` return value untouched.
 *   • The LLM never receives a bloated JSON/text payload in its context window.
 *   • Any serialized model output larger than `maxChars` (default 24,000) is
 *     spilled to a temp file and replaced with a compact summary containing the
 *     file path, byte/char counts, and a short preview.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Tool, ToolSet } from 'ai';

export const DEFAULT_TOOL_OUTPUT_MAX_CHARS = 24_000;
export const DEFAULT_TOOL_OUTPUT_PREVIEW_CHARS = 4_000;

export interface ToolOutputGuardOptions {
  /** Maximum characters allowed in a single tool result sent to the model. */
  maxChars?: number;
  /** Number of leading characters included as a preview when spilled. */
  previewChars?: number;
  /** Directory where oversized payloads are spilled. */
  spillDir?: string;
}

function defaultSpillDir(): string {
  return path.join(os.tmpdir(), 'qeda-tool-outputs');
}

function safeSerialize(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

function extractTextFromModelOutput(result: unknown): {
  serialized: string;
  isJsonOrText: boolean;
} {
  if (!result || typeof result !== 'object') {
    return { serialized: safeSerialize(result), isJsonOrText: false };
  }
  const r = result as Record<string, unknown>;
  if (r.type === 'text' && typeof r.value === 'string') {
    return { serialized: r.value, isJsonOrText: true };
  }
  if (r.type === 'json') {
    return { serialized: safeSerialize(r.value), isJsonOrText: true };
  }
  if (r.type === 'error-text' && typeof r.value === 'string') {
    return { serialized: r.value, isJsonOrText: true };
  }
  if (r.type === 'error-json') {
    return { serialized: safeSerialize(r.value), isJsonOrText: true };
  }
  // Content arrays (e.g. mixed text + images) — measure serialized size but
  // only spill if the text/JSON representation itself is oversized.
  return { serialized: safeSerialize(result), isJsonOrText: false };
}

async function spillPayload(
  toolName: string,
  serialized: string,
  spillDir: string,
): Promise<string> {
  await fs.mkdir(spillDir, { recursive: true });
  const safeName = toolName.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 48);
  const hash = createHash('sha256').update(serialized).digest('hex').slice(0, 10);
  const filePath = path.join(spillDir, `${safeName}-${Date.now()}-${hash}.txt`);
  await fs.writeFile(filePath, serialized, 'utf8');
  return filePath;
}

/**
 * Wrap a single tool's `toModelOutput` so oversized results spill to disk.
 * Preserves any existing `toModelOutput` implementation.
 */
export function guardToolOutput<T extends Tool<any, any>>(
  toolName: string,
  toolDef: T,
  options: ToolOutputGuardOptions = {},
): T {
  if (!toolDef || typeof toolDef !== 'object') return toolDef;

  const maxChars = options.maxChars ?? DEFAULT_TOOL_OUTPUT_MAX_CHARS;
  const previewChars = options.previewChars ?? DEFAULT_TOOL_OUTPUT_PREVIEW_CHARS;
  const spillDir = options.spillDir ?? defaultSpillDir();
  const originalToModelOutput = (toolDef as any).toModelOutput;

  return {
    ...toolDef,
    toModelOutput: async (ctx: { toolCallId: string; input: any; output: any }) => {
      if (typeof originalToModelOutput === 'function') {
        const mapped = await originalToModelOutput(ctx);
        const { serialized, isJsonOrText } = extractTextFromModelOutput(mapped);
        if (!isJsonOrText || serialized.length <= maxChars) {
          return mapped;
        }
        const spilledTo = await spillPayload(toolName, serialized, spillDir);
        const totalBytes = Buffer.byteLength(serialized, 'utf8');
        return {
          type: 'text' as const,
          value: JSON.stringify({
            truncated: true,
            toolName,
            totalChars: serialized.length,
            totalBytes,
            spilledTo,
            preview: serialized.slice(0, previewChars),
            note: `Tool output exceeded ${maxChars} chars (${totalBytes} bytes) and was saved to ${spilledTo}. Inspect specific slices if needed instead of re-running the tool.`,
          }),
        };
      }

      const raw = ctx.output;
      if (raw === undefined || raw === null) {
        return { type: 'text' as const, value: '' };
      }

      const serialized = safeSerialize(raw);
      if (serialized.length <= maxChars) {
        return typeof raw === 'string'
          ? { type: 'text' as const, value: raw }
          : { type: 'json' as const, value: raw };
      }

      const spilledTo = await spillPayload(toolName, serialized, spillDir);
      const totalBytes = Buffer.byteLength(serialized, 'utf8');
      return {
        type: 'text' as const,
        value: JSON.stringify({
          truncated: true,
          toolName,
          totalChars: serialized.length,
          totalBytes,
          spilledTo,
          preview: serialized.slice(0, previewChars),
          note: `Tool output exceeded ${maxChars} chars (${totalBytes} bytes) and was saved to ${spilledTo}. Inspect specific slices if needed instead of re-running the tool.`,
        }),
      };
    },
  };
}

/**
 * Wrap every tool in a `ToolSet` with `guardToolOutput`.
 */
export function withBoundedToolOutput<T extends ToolSet>(
  tools: T,
  options: ToolOutputGuardOptions = {},
): T {
  const out: Record<string, any> = {};
  for (const [name, toolDef] of Object.entries(tools)) {
    out[name] = toolDef ? guardToolOutput(name, toolDef, options) : toolDef;
  }
  return out as T;
}
