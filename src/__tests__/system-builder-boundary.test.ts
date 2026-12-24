/**
 * __tests__/system-builder-boundary.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Guards the Phase 4 system-package contract for `@qeda/system-builder`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const SYSTEM_ROOT = path.join(ROOT, 'systems/builder');

const FORBIDDEN = [
  /from ['"]electron['"]/,
  /from ['"]better-sqlite3['"]/,
  /from ['"]sqlite-vec['"]/,
  /from ['"]node-pty['"]/,
  /from ['"]@nut-tree-fork\/nut-js['"]/,
  /from ['"]@\/(?!qeda)/,
  /from ['"].*\/src\//,
  /from ['"]@qeda\/system-(studio|motion|trace|terminal|music|workspace)['"]/,
];

function walk(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

describe('@qeda/system-builder boundary', () => {
  const files = walk(path.join(SYSTEM_ROOT, 'src'));

  it('exports a typed system manifest', () => {
    const manifest = fs.readFileSync(
      path.join(SYSTEM_ROOT, 'src/index.ts'),
      'utf8',
    );
    expect(manifest).toContain('SYSTEM_BUILDER_PACKAGE');
    expect(manifest).toContain('registerBuilderHandlers');
    expect(manifest).toContain('bindBuilderHost');
    expect(
      fs.readFileSync(path.join(SYSTEM_ROOT, 'src/renderer.ts'), 'utf8'),
    ).toContain('BuilderPage');
  });

  it('does not import Electron, native addons, src/, or other systems', () => {
    const violations: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const pattern of FORBIDDEN) {
        if (pattern.test(text)) {
          violations.push(`${path.relative(ROOT, file)} matches ${pattern}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps ipc-contracts free of Builder src/ type imports', () => {
    const contracts = walk(path.join(ROOT, 'packages/ipc-contracts/src'));
    const leaks = contracts.filter((file) =>
      /src\/lib\/builder|src\/lib\/acp|src\/main\/db\/code-projects|src\/main\/opencode/.test(
        fs.readFileSync(file, 'utf8'),
      ),
    );
    expect(leaks).toEqual([]);
  });
});
