/**
 * IPC-facing primitive pack contracts.
 * Runtime validation stays in @qeda/system-studio.
 */
import type { PrimitivePack } from './manifest.js';

export interface PrimitivePackBundle {
  pack: unknown;
  manifests: Record<string, unknown>;
  sources: Record<string, string>;
  assets: Record<string, string>;
  readErrors?: string[];
}

export interface InstalledCodeSource {
  entry: string;
  source: string;
  files: Record<string, string>;
}

export interface InstalledPrimitivePack {
  pack: PrimitivePack;
  codeSources: InstalledCodeSource[];
}

export type PrimitivePackValidation =
  | { ok: true; installed: InstalledPrimitivePack; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

export type PrimitivePackStatus = 'builtin' | 'active' | 'disabled' | 'error';

export interface PrimitivePackSummary {
  packId: string;
  version: string;
  name: string;
  author: string | null;
  license: string | null;
  source: 'builtin' | 'installed';
  status: PrimitivePackStatus;
  enabled: boolean;
  error: string | null;
  primitiveCount: number;
}

export type PrimitivePackInstallRecord =
  | { status: 'installed'; pack: PrimitivePackSummary; warnings: string[] }
  | { status: 'rejected'; errors: string[]; warnings: string[] };

export type PrimitivePackInstallOutcome =
  | { status: 'cancelled' }
  | PrimitivePackInstallRecord;
