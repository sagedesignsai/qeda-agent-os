/**
 * __tests__/system-studio-boundary.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Guards the Phase 4 system-package contract for `@qeda/system-studio`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const SYSTEM_ROOT = path.join(ROOT, 'systems/studio');

const FORBIDDEN = [
  /from ['"]electron['"]/,
  /from ['"]better-sqlite3['"]/,
  /from ['"]sqlite-vec['"]/,
  /from ['"]node-pty['"]/,
  /from ['"]@nut-tree-fork\/nut-js['"]/,
  /from ['"]music-tag-native['"]/,
  /from ['"]@\/(?!qeda)/,
  /from ['"].*\/src\//,
  /from ['"]@qeda\/system-(builder|motion|trace|terminal|music|workspace)['"]/,
];

function walk(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

describe('@qeda/system-studio boundary', () => {
  const files = walk(path.join(SYSTEM_ROOT, 'src'));

  it('exports a typed system manifest', () => {
    const manifest = fs.readFileSync(path.join(SYSTEM_ROOT, 'src/index.ts'), 'utf8');
    expect(manifest).toContain('SYSTEM_STUDIO_PACKAGE');
    expect(manifest).toContain('registerStudioHandlers');
    expect(manifest).toContain('bindStudioHost');
    expect(
      fs.readFileSync(path.join(SYSTEM_ROOT, 'src/renderer.ts'), 'utf8'),
    ).toContain('StudioPage');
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

  it('keeps ipc-contracts free of Studio src/ type imports', () => {
    const contracts = walk(path.join(ROOT, 'packages/ipc-contracts/src'));
    const leaks = contracts.filter((file) =>
      /src\/lib\/studio|src\/lib\/studio-types|src\/lib\/tts\/types|src\/lib\/motion\/types|src\/lib\/trace\/types/.test(
        fs.readFileSync(file, 'utf8'),
      ),
    );
    expect(leaks).toEqual([]);
  });

  it('keeps lifted shared packages free of src/ imports', () => {
    const lifted = [
      ...walk(path.join(ROOT, 'packages/ipc-contracts/src/studio')),
      ...walk(path.join(ROOT, 'packages/ipc-contracts/src/motion')),
      ...walk(path.join(ROOT, 'packages/ipc-contracts/src/trace')),
      ...walk(path.join(ROOT, 'packages/ipc-contracts/src/tts')),
      path.join(ROOT, 'packages/ipc-contracts/src/session.ts'),
      path.join(ROOT, 'packages/agent-core/src/subagent.ts'),
      path.join(ROOT, 'packages/copilot-ui/src/use-ipc.ts'),
      path.join(ROOT, 'packages/copilot-ui/src/use-project-scope.ts'),
      path.join(ROOT, 'packages/copilot-ui/src/use-agent-plan.ts'),
      path.join(ROOT, 'packages/ui/src/PageHeader.tsx'),
      path.join(ROOT, 'packages/ui/src/OverflowMenu.tsx'),
      path.join(ROOT, 'packages/ui/src/TraceTransformGizmo.tsx'),
      path.join(ROOT, 'packages/ui/src/gizmo-geometry.ts'),
      ...walk(path.join(ROOT, 'packages/media-core/src')),
    ];
    const leaks = lifted.filter((file) =>
      /from ['"].*src\//.test(fs.readFileSync(file, 'utf8')),
    );
    expect(leaks).toEqual([]);
  });
});
