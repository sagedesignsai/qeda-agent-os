/**
 * __tests__/studio-primitive-packs.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure pack validation and registry activation (phase 6): the QA gate rejects
 * bad primitives with a reason, and an applied pack resolves and un-applies
 * cleanly.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'fs';
import path from 'path';
import {
  applyInstalledPrimitivePacks,
  validatePrimitivePackBundle,
  type PrimitivePackBundle,
} from '../lib/studio/primitives/packs';
import { getPrimitiveRegistry } from '../lib/studio/primitives/registry';
import { hasCodePrimitiveSource } from '../lib/studio/primitives/code/sources';

const FIXTURE = path.join(
  __dirname,
  '..',
  '__fixtures__',
  'studio-primitive-pack',
);
const MANIFEST_PATH = 'primitives/pulse.json';
const SOURCE_PATH = 'sources/pulse.js';

type JsonObject = Record<string, unknown>;

function readFixtureBundle(): PrimitivePackBundle {
  const read = (relative: string) =>
    fs.readFileSync(path.join(FIXTURE, relative), 'utf8');
  return {
    pack: JSON.parse(read('pack.json')),
    manifests: { [MANIFEST_PATH]: JSON.parse(read(MANIFEST_PATH)) },
    sources: { [SOURCE_PATH]: read(SOURCE_PATH) },
    assets: {},
  };
}

function patchManifest(
  bundle: PrimitivePackBundle,
  patch: (manifest: JsonObject) => void,
): PrimitivePackBundle {
  const manifest = JSON.parse(
    JSON.stringify(bundle.manifests[MANIFEST_PATH]),
  ) as JsonObject;
  patch(manifest);
  return { ...bundle, manifests: { [MANIFEST_PATH]: manifest } };
}

function sampleVersion(version: string): PrimitivePackBundle {
  const bundle = readFixtureBundle();
  return {
    ...bundle,
    pack: { ...(bundle.pack as JsonObject), version },
    manifests: {
      [MANIFEST_PATH]: {
        ...(bundle.manifests[MANIFEST_PATH] as JsonObject),
        version,
        execution: { entry: `code/qeda.sample/pulse/${version}` },
      },
    },
  };
}

function expectInstalled(bundle: PrimitivePackBundle) {
  const result = validatePrimitivePackBundle(bundle);
  if (!result.ok) {
    throw new Error(`Expected pack to validate:\n${result.errors.join('\n')}`);
  }
  return result.installed;
}

afterEach(() => {
  applyInstalledPrimitivePacks([]);
});

describe('validatePrimitivePackBundle', () => {
  it('accepts the sample pack and keys its code source by version', () => {
    const installed = expectInstalled(readFixtureBundle());

    expect(installed.pack.id).toBe('qeda.sample');
    expect(installed.pack.primitives.map((manifest) => manifest.id)).toEqual([
      'qeda.sample/pulse',
    ]);
    expect(installed.codeSources.map((source) => source.entry)).toEqual([
      'code/qeda.sample/pulse/1.0.0',
    ]);
  });

  it('rejects Math.random with its rule code, message and source line', () => {
    const bundle = readFixtureBundle();
    const withNoise = {
      ...bundle,
      sources: {
        [SOURCE_PATH]: `${bundle.sources[SOURCE_PATH]}\nvar noise = Math.random();\n`,
      },
    };

    const result = validatePrimitivePackBundle(withNoise);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    const report = result.errors.join('\n');
    expect(report).toMatch(/\[unseeded-random\]/);
    expect(report).toMatch(/Math\.random\(\) is forbidden/);
    expect(report).toMatch(/sources\/pulse\.js:\d+/);
  });

  it('rejects code primitives that request network access', () => {
    const bundle = patchManifest(readFixtureBundle(), (manifest) => {
      manifest.capabilities = { network: true };
    });

    const result = validatePrimitivePackBundle(bundle);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toMatch(/network/i);
  });

  it('rejects a primitive outside the pack namespace', () => {
    const bundle = patchManifest(readFixtureBundle(), (manifest) => {
      manifest.id = 'other.pack/pulse';
    });

    const result = validatePrimitivePackBundle(bundle);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toMatch(
      /must start with "qeda\.sample\/"/,
    );
  });

  it('rejects recipe and native primitives, which must stay compiled into the app', () => {
    const bundle = patchManifest(readFixtureBundle(), (manifest) => {
      manifest.kind = 'native';
      manifest.execution = { entry: 'native/cursor-emphasis' };
    });

    const result = validatePrimitivePackBundle(bundle);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toMatch(
      /packs may only ship code primitives/,
    );
  });

  it('requires the version-scoped execution entry', () => {
    const bundle = patchManifest(readFixtureBundle(), (manifest) => {
      manifest.execution = { entry: 'code/qeda.sample/pulse' };
    });

    const result = validatePrimitivePackBundle(bundle);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toMatch(
      /execution\.entry must be "code\/qeda\.sample\/pulse\/1\.0\.0"/,
    );
  });

  it('reports a missing sandbox source file', () => {
    const result = validatePrimitivePackBundle({
      ...readFixtureBundle(),
      sources: {},
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toMatch(
      /sources\/pulse\.js \[missing-source\]/,
    );
  });

  it('rejects vendored files that are not present in assets/', () => {
    const bundle = patchManifest(readFixtureBundle(), (manifest) => {
      manifest.execution = {
        entry: 'code/qeda.sample/pulse/1.0.0',
        files: ['device.svg'],
      };
    });

    const result = validatePrimitivePackBundle(bundle);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toMatch(
      /vendored file "device\.svg" is missing from assets\//,
    );
  });

  it('rejects a pack id reserved for a built-in pack', () => {
    const result = validatePrimitivePackBundle(readFixtureBundle(), {
      reservedPackIds: ['qeda.sample'],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toMatch(/reserved for a built-in pack/);
  });

  it('surfaces files that could not be read', () => {
    const result = validatePrimitivePackBundle({
      ...readFixtureBundle(),
      pack: undefined,
      readErrors: ['pack.json: not found'],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toContain('pack.json: not found');
  });
});

describe('applyInstalledPrimitivePacks', () => {
  it('makes the pack primitive resolvable and registers its sandbox source', () => {
    applyInstalledPrimitivePacks([expectInstalled(readFixtureBundle())]);

    const registry = getPrimitiveRegistry();
    expect(registry.get('qeda.sample/pulse')?.version).toBe('1.0.0');
    expect(registry.getEntry('qeda.sample/pulse')?.source).toBe('pack');
    expect(hasCodePrimitiveSource('code/qeda.sample/pulse/1.0.0')).toBe(true);
  });

  it('keeps two versions addressable and resolves the highest by default', () => {
    applyInstalledPrimitivePacks([
      expectInstalled(sampleVersion('1.0.0')),
      expectInstalled(sampleVersion('1.1.0')),
    ]);

    const registry = getPrimitiveRegistry();
    expect(registry.get('qeda.sample/pulse', '1.0.0')?.version).toBe('1.0.0');
    expect(registry.get('qeda.sample/pulse')?.version).toBe('1.1.0');
    expect(hasCodePrimitiveSource('code/qeda.sample/pulse/1.0.0')).toBe(true);
    expect(hasCodePrimitiveSource('code/qeda.sample/pulse/1.1.0')).toBe(true);
  });

  it('removes the primitive and its source when the pack is no longer applied', () => {
    applyInstalledPrimitivePacks([expectInstalled(readFixtureBundle())]);

    applyInstalledPrimitivePacks([]);

    expect(getPrimitiveRegistry().get('qeda.sample/pulse')).toBeUndefined();
    expect(hasCodePrimitiveSource('code/qeda.sample/pulse/1.0.0')).toBe(false);
  });
});
