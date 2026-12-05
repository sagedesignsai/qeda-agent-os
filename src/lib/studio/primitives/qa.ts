/**
 * lib/studio/primitives/qa.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Publish gate for content primitives.
 *
 * Structural rules live in `manifest.ts` (Zod). This module adds the rules Zod
 * cannot express:
 *
 *   - code primitives must ship a source and may not reach the network;
 *   - author source may not read the wall clock, use unseeded randomness, or
 *     escape the sandbox;
 *   - async scheduling APIs are rejected because the seek contract is
 *     synchronous per sampled frame.
 *
 * Pure and dependency-free so both the main process and the renderer can call
 * it before a primitive enters a pack.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { PrimitiveManifest } from './manifest';

export type PrimitiveQaSeverity = 'error' | 'warning';

export interface PrimitiveQaIssue {
  code: string;
  severity: PrimitiveQaSeverity;
  message: string;
  /** 1-based line number when the issue comes from source scanning. */
  line?: number;
}

export interface PrimitiveQaResult {
  ok: boolean;
  issues: PrimitiveQaIssue[];
}

interface ForbiddenPattern {
  code: string;
  pattern: RegExp;
  message: string;
  severity?: PrimitiveQaSeverity;
}

const FORBIDDEN_SOURCE_PATTERNS: readonly ForbiddenPattern[] = [
  {
    code: 'wall-clock',
    pattern: /\bDate\.now\s*\(|\bnew\s+Date\s*\(/,
    message:
      'Wall-clock time is non-deterministic. Use the `t` argument passed to seek(t).',
  },
  {
    code: 'performance-clock',
    pattern: /\bperformance\.now\s*\(/,
    message:
      'performance.now() is non-deterministic. Use the `t` argument passed to seek(t).',
  },
  {
    code: 'unseeded-random',
    pattern: /\bMath\.random\s*\(/,
    message:
      'Math.random() is forbidden. Use a hash of the particle index or the seeded shim.',
  },
  {
    code: 'network-fetch',
    pattern: /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b/,
    message: 'Network access is blocked during render. Vendor assets into the pack.',
  },
  {
    code: 'storage',
    pattern: /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\.cookie\b/,
    message: 'Storage is unavailable inside the sandbox and breaks determinism.',
  },
  {
    code: 'dynamic-eval',
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(|\bimport\s*\(/,
    message: 'Dynamic code evaluation is blocked by the sandbox CSP.',
  },
  {
    code: 'node-escape',
    pattern: /\brequire\s*\(|\bprocess\.|\bipcRenderer\b|\b__dirname\b|\b__filename\b/,
    message: 'Node APIs are unavailable inside the sandbox.',
  },
  {
    code: 'parent-access',
    pattern: /\bwindow\.parent\b|\bwindow\.top\b|\bparent\.postMessage\b/,
    message:
      'The sandbox owns the parent channel. Author code must not post messages itself.',
  },
  {
    code: 'async-scheduling',
    pattern: /\bsetTimeout\s*\(|\bsetInterval\s*\(|\brequestAnimationFrame\s*\(/,
    message:
      'Async scheduling is non-deterministic. Draw synchronously from seek(t).',
  },
  {
    code: 'external-media',
    pattern: /\bhttps?:\/\//,
    message: 'Remote URLs are blocked. Use data: or blob: assets shipped with the pack.',
  },
];

const WARNING_SOURCE_PATTERNS: readonly ForbiddenPattern[] = [
  {
    code: 'manual-capture',
    pattern: /\bcreateImageBitmap\s*\(|\btoDataURL\s*\(|\btoBlob\s*\(/,
    message:
      'The runtime captures the canvas; author code should only draw into it.',
    severity: 'warning',
  },
  {
    code: 'inner-html',
    pattern: /\binnerHTML\b/,
    message: 'Avoid innerHTML; build visuals on the canvas instead.',
    severity: 'warning',
  },
];

/** Scan author source for determinism and sandbox violations. */
export function lintPrimitiveSource(source: string): PrimitiveQaIssue[] {
  const issues: PrimitiveQaIssue[] = [];
  const lines = source.split(/\r?\n/);

  lines.forEach((line, index) => {
    // Skip whole-line comments so documentation can mention forbidden APIs.
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;

    for (const rule of [...FORBIDDEN_SOURCE_PATTERNS, ...WARNING_SOURCE_PATTERNS]) {
      if (!rule.pattern.test(line)) continue;
      issues.push({
        code: rule.code,
        severity: rule.severity ?? 'error',
        message: rule.message,
        line: index + 1,
      });
    }
  });

  return issues;
}

/** Validate a manifest plus (for code primitives) its author source. */
export function validatePrimitiveForPublish(
  manifest: PrimitiveManifest,
  source?: string,
): PrimitiveQaResult {
  const issues: PrimitiveQaIssue[] = [];

  if (manifest.kind === 'code') {
    if (!source || source.trim().length === 0) {
      issues.push({
        code: 'missing-source',
        severity: 'error',
        message: `Code primitive "${manifest.id}" must ship a sandbox source file.`,
      });
    } else {
      issues.push(...lintPrimitiveSource(source));
    }

    if (manifest.capabilities?.network === true) {
      issues.push({
        code: 'network-capability',
        severity: 'error',
        message: 'Code primitives may not request network access at render time.',
      });
    }
  }

  if (manifest.kind === 'native' && manifest.execution.files?.length) {
    issues.push({
      code: 'native-files',
      severity: 'warning',
      message:
        'Native primitives are compiled; execution.files is ignored. Move the code into a code primitive instead.',
    });
  }

  return {
    ok: issues.every((issue) => issue.severity !== 'error'),
    issues,
  };
}
