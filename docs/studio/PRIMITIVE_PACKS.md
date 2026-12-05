# Content primitive packs

Packs distribute content primitives (see `CONTENT_PRIMITIVE_SYSTEM_PLAN.md`, phase 6). This page is the format and lifecycle reference for pack authors and maintainers.

## Scope in this phase

- Packs ship **code primitives** only. Recipe and native primitives run compiled materialisers and renderers, so they stay in the app build.
- Packs are installed from a **local folder**. There is no remote catalogue or signature check yet; `license` is mandatory.
- The agent does not author packs yet. Authoring is manual, and the QA gate below runs on install.

## Folder layout

```
<pack>/
  pack.json                 pack manifest
  primitives/<slug>.json    one primitive manifest per entry in pack.json
  sources/<slug>.js         sandbox source for each code primitive
  assets/<file>            vendored images named by execution.files
```

`pack.json`:

```json
{
  "schemaVersion": 1,
  "id": "acme.demo",
  "name": "Acme Demo Pack",
  "version": "1.0.0",
  "author": "Acme",
  "license": "MIT",
  "primitives": ["primitives/pulse.json"]
}
```

- `id` is lowercase and dotted. It must not be a built-in pack id (`qeda.core`).
- `version` is semver. Two versions of one pack can be installed side by side.
- `primitives` lists manifest paths relative to the pack folder. Paths must match `primitives/<slug>.json`.

## Primitive rules

Each manifest must satisfy the contract in `src/lib/studio/primitives/manifest.ts`, plus these pack rules:

| Rule | Why |
|---|---|
| `kind` is `code` | Recipe and native primitives are compiled into the app. |
| `id` is `<pack id>/<slug>` | Keeps ids namespaced so packs cannot shadow each other. |
| `execution.entry` is `code/<pack id>/<slug>/<version>` | Sandbox sources are keyed by entry. The version suffix lets two installed versions coexist. |
| `capabilities.network` is not `true` | Code primitives render without network access. |
| Source is `sources/<slug>.js` | Fixed location, so the loader never reads arbitrary paths. |
| Each `execution.files` name exists in `assets/` | Vendored images are data-URL'd at load time. Images only, max 8 MB each, max 12 per primitive. |

Sandbox source uses the same contract as the built-in code primitives: define `window.setup(api)` and `window.seek(t)`. `t` is in **seconds**. Frames must be pure functions of `t`, `api.vars` and the vendored assets.

## QA gate (runs on install)

A pack is rejected, with every reason listed, if any of these fail:

- `pack.json` or a manifest is malformed, or a listed file is missing.
- A primitive id is outside the pack namespace, or duplicated.
- The source uses a forbidden API. The gate scans for wall-clock time (`Date.now`, `new Date`, `performance.now`), unseeded randomness (`Math.random`), network access (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`), storage, dynamic evaluation (`eval`, `new Function`, `import(`), Node or Electron globals, parent-window access, and async scheduling (`setTimeout`, `setInterval`, `requestAnimationFrame`).
- The entry, network capability, or vendored-asset rules above are violated.

Each rejection names the rule code and, where relevant, the source line, for example:

```
primitives/pulse.json (qeda.sample/pulse): sources/pulse.js:14 [unseeded-random] Math.random() is forbidden. Use a hash of the particle index or the seeded shim.
```

Packs are validated again every time they load. An edited or damaged installed folder is marked `error` and its primitives are left out of the shelf. Nothing is rendered from it.

## Lifecycle

- **Install** (Packs → Install pack…): choose a folder. A passing pack is copied to `<userData>/studio/packs/<pack id>/<version>/` and recorded in `studio_primitive_packs`, enabled.
- **Disable / Enable**: hides or restores a pack's primitives without deleting files. Projects that already contain its clips keep working once it is re-enabled.
- **Remove**: deletes the row, the copied folder and the sandbox source.
- **Reload**: on app start the renderer and main process load every enabled pack before anything renders. An inserted primitive resolves by `{ primitiveId, version }` in the clip payload, so a project reopens with the same primitive once its pack is installed.

Version resolution follows the registry rules: an exact `version` pins a primitive. Without one, the highest installed version wins.

## Where the code lives

| Concern | File |
|---|---|
| Validation, QA composition, activation | `src/lib/studio/primitives/packs.ts` |
| Forbidden-API lint and publish gate | `src/lib/studio/primitives/qa.ts` |
| Shelf and version resolution | `src/lib/studio/primitives/registry.ts` |
| Folder reading, install, enable, remove | `src/main/studio-primitive-packs.ts` |
| IPC transport | `src/main/ipc/handlers/studio-primitive-packs.ts` |
| Renderer sync | `src/lib/studio/primitives/pack-sync.ts` |
| Pack browser | `src/components/studio/content/primitives/PrimitivePackBrowser.tsx` |
| Sample pack used by tests | `src/__fixtures__/studio-primitive-pack/` |

## Not yet implemented

- Author pipeline (draft, contact sheet, save-to-pack) and agent tools for authoring.
- Determinism check that renders the same frame twice and compares hashes.
- Recording of `primitivePacks` pins on takes. Clips already pin `{ primitiveId, version }`.
- Pack signatures and remote distribution.
