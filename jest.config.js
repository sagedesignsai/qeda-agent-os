const { createRequire } = require('node:module');
const toolingRequire = createRequire(
  require.resolve('./.erb/tooling/package.json'),
);

module.exports = {
  modulePathIgnorePatterns: ['<rootDir>/release/app/package.json'],
  moduleDirectories: ['node_modules', 'release/app/node_modules', 'src'],
  moduleFileExtensions: ['js', 'jsx', 'ts', 'tsx', 'json'],
  moduleNameMapper: {
    '\\.svg\\?react$': '<rootDir>/.erb/mocks/svgComponentMock.js',
    '\\.(jpg|jpeg|png|gif|eot|otf|webp|svg|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga|ogg)(\\?url)?$':
      '<rootDir>/.erb/mocks/fileMock.js',
    '\\.(css|less|sass|scss)$': 'identity-obj-proxy',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@qeda/ipc-contracts$': '<rootDir>/packages/ipc-contracts/src/index.ts',
    '^@qeda/agent-core$': '<rootDir>/packages/agent-core/src/index.ts',
    '^@qeda/agent-core/acp$': '<rootDir>/packages/agent-core/src/acp/index.ts',
    '^@qeda/agent-core/acp/(.*)$':
      '<rootDir>/packages/agent-core/src/acp/$1.ts',
    '^@qeda/copilot-ui$': '<rootDir>/packages/copilot-ui/src/index.ts',
    '^@qeda/db-core$': '<rootDir>/packages/db-core/src/index.ts',
    '^@qeda/ui$': '<rootDir>/packages/ui/src/index.ts',
    '^@qeda/ui/utils$': '<rootDir>/packages/ui/src/utils.ts',
    '^@qeda/ui/use-mobile$': '<rootDir>/packages/ui/src/use-mobile.ts',
    '^@qeda/ui/PlanPanel$': '<rootDir>/packages/ui/src/PlanPanel.tsx',
    '^@qeda/ui/PromptCapsule$': '<rootDir>/packages/ui/src/PromptCapsule.tsx',
    '^@qeda/ui/ai-elements/(.*)$': '<rootDir>/packages/ui/src/ai-elements/$1.tsx',
    '^@qeda/ui/(.*)$': '<rootDir>/packages/ui/src/$1.tsx',
    '^@qeda/system-builder$': '<rootDir>/systems/builder/src/index.ts',
    '^@qeda/system-builder/main$': '<rootDir>/systems/builder/src/main.ts',
    '^@qeda/system-builder/renderer$':
      '<rootDir>/systems/builder/src/renderer.ts',
    '^@qeda/system-builder/host$': '<rootDir>/systems/builder/src/host.ts',
    '^@qeda/media-core$': '<rootDir>/packages/media-core/src/index.ts',
    '^@qeda/system-studio$': '<rootDir>/systems/studio/src/index.ts',
    '^@qeda/system-studio/main$': '<rootDir>/systems/studio/src/main.ts',
    '^@qeda/system-studio/renderer$':
      '<rootDir>/systems/studio/src/renderer.ts',
    '^@qeda/system-studio/host$': '<rootDir>/systems/studio/src/host.ts',
    '^@qeda/system-motion$': '<rootDir>/systems/motion/src/index.ts',
    '^@qeda/system-motion/main$': '<rootDir>/systems/motion/src/main.ts',
    '^@qeda/system-motion/renderer$':
      '<rootDir>/systems/motion/src/renderer.ts',
    '^@qeda/system-motion/host$': '<rootDir>/systems/motion/src/host.ts',
    '^property-graph$': '<rootDir>/.erb/mocks/propertyGraphMock.cjs',
    // TypeScript ESM-style relative imports ('./x.js' for './x.ts').
    '^(\\.{1,2}/.*)\\.js$': '$1',
    // ESM-only packages that Jest cannot require directly.
    '^@streamdown/(cjk|code|math|mermaid)$':
      '<rootDir>/.erb/mocks/streamdownPluginsMock.js',
    '^streamdown$': '<rootDir>/.erb/mocks/streamdownMock.js',
    '^nanoid$': '<rootDir>/.erb/mocks/nanoidMock.js',
    '^react-resizable-panels$': '<rootDir>/.erb/mocks/resizablePanelsMock.js',
    '^use-stick-to-bottom$': '<rootDir>/.erb/mocks/useStickToBottomMock.js',
    '^@react-pdf/renderer$': '<rootDir>/.erb/mocks/reactPdfMock.js',
    '^shiki$': '<rootDir>/.erb/mocks/shikiMock.js',
    '^electron$': '<rootDir>/.erb/mocks/electronMock.js',
    '^@opencode/client(/.*)?$': '<rootDir>/.erb/mocks/opencodeClientMock.js',
    '^@nut-tree-fork/nut-js$': '<rootDir>/.erb/mocks/nutJsMock.js',
    '^mediabunny$': '<rootDir>/.erb/mocks/mediabunnyMock.js',
    '^@ai-sdk/(.*)$': '<rootDir>/.erb/mocks/aiMock.js',
    '^ai$': '<rootDir>/.erb/mocks/aiMock.js',
    // Monaco needs layout/workers; the Builder editor is tested through a
    // textarea stand-in that keeps the value/onChange/save-command contract.
    '^monaco-editor/(editor|language)/.*\\?worker$':
      '<rootDir>/.erb/mocks/workerMock.js',
    '^monaco-editor$': '<rootDir>/.erb/mocks/monacoEditorMock.js',
    '^@monaco-editor/react$': '<rootDir>/.erb/mocks/monacoReactMock.js',
  },
  setupFiles: [
    './.erb/scripts/check-build-exists.ts',
    './.erb/scripts/bind-studio-test-host.ts',
    './.erb/scripts/bind-motion-test-host.ts',
  ],
  testEnvironment: 'jsdom',
  testEnvironmentOptions: {
    url: 'http://localhost/',
  },
  testPathIgnorePatterns: [
    'release/app/dist',
    '.erb/dll',
    // Bun-only deterministic harness tests (need the real ESM AI SDK + Electron shim).
    '<rootDir>/scripts/agent-harness/',
  ],
  transform: {
    // Workspace packages inherit nodenext from tsconfig.base.json. Jest needs
    // them emitted as CommonJS, same as the OpenCode plugin.
    '^<rootDir>/(packages|systems)/.+\\.(ts|tsx)$': [
      toolingRequire.resolve('ts-jest'),
      {
        compiler: toolingRequire.resolve('typescript'),
        tsconfig: {
          isolatedModules: true,
          module: 'CommonJS',
          moduleResolution: 'Node',
          target: 'ES2022',
          jsx: 'react-jsx',
          esModuleInterop: true,
          types: ['node', 'jest'],
        },
      },
    ],
    // The plugin has its own tsconfig (ESNext for OpenCode). Jest needs it
    // emitted as CommonJS under its own test runner.
    '^<rootDir>/plugins/qeda-builder/src/.*\\.ts$': [
      toolingRequire.resolve('ts-jest'),
      {
        compiler: toolingRequire.resolve('typescript'),
        tsconfig: {
          isolatedModules: true,
          module: 'CommonJS',
          moduleResolution: 'Node',
          target: 'ES2022',
          esModuleInterop: true,
          types: ['node'],
        },
      },
    ],
    '\\.(ts|tsx|js|jsx)$': [
      toolingRequire.resolve('ts-jest'),
      {
        compiler: toolingRequire.resolve('typescript'),
        tsconfig: {
          isolatedModules: true,
        },
      },
    ],
  },
};
