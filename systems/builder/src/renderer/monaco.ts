/**
 * renderer/monaco.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * One bundled Monaco for the whole renderer, with local language workers.
 *
 * WHY NOT THE DEFAULT LOADER
 * ──────────────────────────
 * `@monaco-editor/react` loads Monaco from a CDN unless it is handed a local
 * instance. Qeda is an offline desktop app, so the editor ships inside the
 * renderer bundle (`loader.config({ monaco })` in the editor component) and the
 * workers are emitted by Vite as same-origin chunks. Nothing is fetched at
 * runtime, and the `worker-src 'self' blob:` CSP in index.html already allows
 * them.
 *
 * Workers are keyed by Monaco's language *label*: typescript/javascript share
 * the ts worker, css/scss/less the css worker, html/handlebars/razor the html
 * worker, json its own. Everything else — including plain text — uses the base
 * editor worker.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import * as monaco from 'monaco-editor';
// Monaco 0.58's package exports map these to `esm/vs/...`; the historical
// `monaco-editor/esm/vs/...` specifier no longer resolves.
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import CssWorker from 'monaco-editor/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string): Worker {
    switch (label) {
      case 'json':
        return new JsonWorker();
      case 'css':
      case 'scss':
      case 'less':
        return new CssWorker();
      case 'html':
      case 'handlebars':
      case 'razor':
        return new HtmlWorker();
      case 'typescript':
      case 'javascript':
        return new TsWorker();
      default:
        return new EditorWorker();
    }
  },
};

export { monaco };
