import path from 'node:path';
import { defineConfig } from 'electron-vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { dependencies as nativeDependencies } from './release/app/package.json';

const root = __dirname;
const nativeModules = Object.keys(nativeDependencies || {});
// Use an array so electron-vite can merge these with its builtin externals.
// Native addons stay external; internal @qeda/* workspace packages are bundled.
const external = [
  'better-sqlite3',
  'sqlite-vec',
  'node-pty',
  '@nut-tree-fork/nut-js',
  'music-tag-native',
  ...nativeModules.flatMap((name) => [
    name,
    new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`),
  ]),
];
const workspacePackages = [
  '@qeda/ipc-contracts',
  '@qeda/db-core',
  '@qeda/agent-core',
  '@qeda/copilot-ui',
  '@qeda/opencode-builder',
  '@qeda/ui',
  '@qeda/system-builder',
  '@qeda/media-core',
  '@qeda/system-studio',
  '@qeda/system-motion',
];
const workspaceAliases = {
  '@qeda/ipc-contracts': path.join(root, 'packages/ipc-contracts/src/index.ts'),
  '@qeda/db-core': path.join(root, 'packages/db-core/src/index.ts'),
  '@qeda/agent-core/acp': path.join(root, 'packages/agent-core/src/acp/index.ts'),
  '@qeda/agent-core': path.join(root, 'packages/agent-core/src/index.ts'),
  '@qeda/copilot-ui': path.join(root, 'packages/copilot-ui/src/index.ts'),
  '@qeda/ui': path.join(root, 'packages/ui/src'),
  '@qeda/system-builder/host': path.join(root, 'systems/builder/src/host.ts'),
  '@qeda/system-builder/main': path.join(root, 'systems/builder/src/main.ts'),
  '@qeda/system-builder/renderer': path.join(
    root,
    'systems/builder/src/renderer.ts',
  ),
  '@qeda/system-builder': path.join(root, 'systems/builder/src'),
  '@qeda/media-core': path.join(root, 'packages/media-core/src/index.ts'),
  '@qeda/system-studio/host': path.join(root, 'systems/studio/src/host.ts'),
  '@qeda/system-studio/main': path.join(root, 'systems/studio/src/main.ts'),
  '@qeda/system-studio/renderer': path.join(
    root,
    'systems/studio/src/renderer.ts',
  ),
  '@qeda/system-studio': path.join(root, 'systems/studio/src'),
  '@qeda/system-motion/host': path.join(root, 'systems/motion/src/host.ts'),
  '@qeda/system-motion/main': path.join(root, 'systems/motion/src/main.ts'),
  '@qeda/system-motion/renderer': path.join(
    root,
    'systems/motion/src/renderer.ts',
  ),
  '@qeda/system-motion': path.join(root, 'systems/motion/src'),
};

export default defineConfig({
  main: {
    resolve: {
      alias: {
        '@': path.join(root, 'src'),
        ...workspaceAliases,
      },
    },
    build: {
      outDir: 'release/app/dist/main',
      sourcemap: process.env.VITE_BUILD_SOURCEMAP !== 'false',
      // Bundle JS deps (including @qeda/* workspace packages). Native addons
      // stay on the explicit `external` list below.
      externalizeDeps: false,
      rollupOptions: {
        input: path.join(root, 'src/main/main.ts'),
        external,
        output: { entryFileNames: 'main.js' },
      },
    },
  },
  preload: {
    resolve: {
      alias: {
        '@': path.join(root, 'src'),
        ...workspaceAliases,
      },
    },
    build: {
      outDir: 'release/app/dist/preload',
      sourcemap: process.env.VITE_BUILD_SOURCEMAP !== 'false',
      externalizeDeps: false,
      rollupOptions: {
        input: path.join(root, 'src/main/preload.ts'),
        external,
        output: { entryFileNames: 'preload.js' },
      },
    },
  },
  renderer: {
    root: path.join(root, 'src/renderer'),
    base: './',
    plugins: [react({}), svgr(), tailwindcss()],
    resolve: {
      // Mirrors the `@/*` path alias in tsconfig.json (used by shadcn/ui).
      alias: {
        '@': path.join(root, 'src'),
        ...workspaceAliases,
      },
    },
    optimizeDeps: {
      include: ['@react-pdf/renderer'],
      exclude: workspacePackages,
    },
    server: {
      host: 'localhost',
      port: Number(process.env.PORT || 1212),
      strictPort: true,
    },
    build: {
      outDir: path.join(root, 'release/app/dist/renderer'),
      emptyOutDir: true,
      minify: 'esbuild',
      sourcemap: process.env.VITE_BUILD_SOURCEMAP !== 'false',
      rollupOptions: {
        input: {
          renderer: path.join(root, 'src/renderer/index.html'),
          'motion-render': path.join(root, 'src/renderer/motion-render.html'),
          'trace-render': path.join(root, 'src/renderer/trace-render.html'),
        },
        output: {
          entryFileNames: (chunk) =>
            chunk.name.includes('motion-render')
              ? 'motion-render.js'
              : chunk.name.includes('trace-render')
                ? 'trace-render.js'
                : 'renderer.js',
        },
        // shadcn/ui components ship a `'use client'` directive that is a no-op
        // outside of React Server Components.
        onwarn(warning, warn) {
          if (
            warning.code === 'MODULE_LEVEL_DIRECTIVE' &&
            warning.message.includes('use client')
          ) {
            return;
          }
          warn(warning);
        },
      },
    },
  },
});
