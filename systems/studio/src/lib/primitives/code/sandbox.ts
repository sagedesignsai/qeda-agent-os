/**
 * lib/studio/primitives/code/sandbox.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Builds the sandboxed document a code primitive runs inside.
 *
 * The document is deliberately self-contained:
 *   - CSP denies every network and storage channel (`connect-src 'none'`,
 *     `default-src 'none'`), allowing only inline script/style and data/blob
 *     images.
 *   - The iframe is created with `sandbox="allow-scripts"` and *no*
 *     `allow-same-origin`, so it has an opaque origin and cannot touch the
 *     parent document, cookies or local storage.
 *   - Determinism shims replace `Date.now`, `performance.now` and `Math.random`
 *     before author code runs. The clock is driven only by `seek(t)`.
 *   - Network, storage, eval and async-scheduling APIs are replaced with
 *     throwing stubs, so a forbidden call fails immediately and deterministically
 *     instead of relying on the author having read the lint rules.
 *
 * Contract exposed to author code:
 *
 *   window.setup(api)          optional, called once
 *   window.seek(t, api)        required, called for every sampled frame
 *
 *   api = { canvas, ctx, width, height, vars, files, frame }
 *
 * The document is pure to build, which keeps it unit-testable without a DOM.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Escape a script body so it cannot terminate its own `<script>` element. */
export function escapeInlineScript(source: string): string {
  return source.replace(/<\/script/gi, '<\\/script');
}

const DETERMINISM_BOOTSTRAP = String.raw`
(function () {
  'use strict';
  var FIXED_EPOCH = 1700000000000;
  var virtualNow = 0;

  Date.now = function () { return FIXED_EPOCH + virtualNow; };
  try {
    performance.now = function () { return virtualNow; };
  } catch (error) { /* frozen in some engines; Date.now still covers it */ }

  var randomState = 1;
  Math.random = function () {
    randomState = (randomState + 0x6d2b79f5) | 0;
    var t = Math.imul(randomState ^ (randomState >>> 15), 1 | randomState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  window.__resetCodePrimitiveRandom = function (seed) {
    randomState = (seed >>> 0) || 1;
  };
  window.__setCodePrimitiveTime = function (timeMs) {
    virtualNow = Number(timeMs) || 0;
  };

  // Forbidden APIs are replaced with throwing stubs, not merely linted. The
  // CSP already blocks the network; failing synchronously keeps any mistake
  // deterministic and visible instead of arriving as an async CSP violation.
  function block(name) {
    var fail = function () {
      throw new Error(name + '() is not available inside a code primitive');
    };
    try { window[name] = fail; } catch (error) { /* non-configurable */ }
  }
  ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'setTimeout',
   'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'Worker',
   'SharedWorker', 'eval'].forEach(block);
})();
`;

const RUNTIME_BOOTSTRAP = String.raw`
(function () {
  'use strict';
  var canvas = document.getElementById('stage');
  var api = null;
  var vars = {};

  function loadFiles(files) {
    var names = Object.keys(files || {});
    var loaded = Object.create(null);
    return Promise.all(names.map(function (name) {
      var url = files[name];
      return new Promise(function (resolve, reject) {
        if (typeof url !== 'string' || !/^data:image\//i.test(url)) {
          reject(new Error('Vendored file ' + name + ' must be a data:image URL'));
          return;
        }
        var image = new Image();
        image.onload = function () { loaded[name] = image; resolve(); };
        image.onerror = function () { reject(new Error('Could not decode vendored file ' + name)); };
        image.src = url;
      });
    })).then(function () { return loaded; });
  }

  function post(message, transfer) {
    window.parent.postMessage(message, '*', transfer || []);
  }

  function errorMessage(error) {
    return String((error && error.message) || error);
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var message = event.data;
    if (!message || typeof message !== 'object') return;

    if (message.type === 'init') {
      canvas.width = message.width;
      canvas.height = message.height;
      vars = message.vars || {};
      api = {
        canvas: canvas,
        width: canvas.width,
        height: canvas.height,
        vars: vars,
        files: {},
        frame: null,
      };
      // Lazy so a WebGL primitive can claim the canvas before any 2D context
      // exists. Requesting 2D first would permanently disable WebGL on it.
      Object.defineProperty(api, 'ctx', {
        get: function () {
          return canvas.getContext('2d');
        },
      });
      loadFiles(message.files || {})
        .then(function (files) {
          api.files = files;
        })
        .then(function () {
          if (window.__codePrimitiveBootError) {
            throw new Error(window.__codePrimitiveBootError);
          }
          if (typeof window.setup === 'function') return window.setup(api);
          return undefined;
        })
        .then(function () {
          post({ type: 'ready' });
        })
        .catch(function (error) {
          post({ type: 'error', message: errorMessage(error) });
        });
      return;
    }

    if (message.type === 'seek') {
      window.__setCodePrimitiveTime(message.timeMs);
      window.__resetCodePrimitiveRandom(message.seed);
      api.frame = message.frame || null;
      Promise.resolve()
        .then(function () {
          if (typeof window.seek === 'function') {
            return window.seek(message.timeMs / 1000, api);
          }
          return undefined;
        })
        .then(function () {
          return createImageBitmap(canvas).then(function (bitmap) {
            if (api.frame && typeof api.frame.close === 'function') api.frame.close();
            api.frame = null;
            return bitmap;
          });
        })
        .then(function (bitmap) {
          post(
            {
              type: 'frame',
              frameIndex: message.frameIndex,
              bitmap: bitmap,
            },
            [bitmap],
          );
        })
        .catch(function (error) {
          if (api && api.frame && typeof api.frame.close === 'function') api.frame.close();
          if (api) api.frame = null;
          post({
            type: 'error',
            frameIndex: message.frameIndex,
            message: errorMessage(error),
          });
        });
    }
  });

  post({ type: 'booted' });
})();
`;

const SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export interface CodePrimitiveDocumentInput {
  /** Author source, executed inside the sandboxed document. */
  source: string;
  title?: string;
}

/**
 * Author code runs after the determinism/blocking shims and before the message
 * runtime. Wrapping it lets a top-level throw surface as a boot error instead of
 * an uncaught exception the parent never hears about.
 */
function wrapAuthorSource(source: string): string {
  return `(function () {\n  try {\n${source}\n  } catch (error) {\n    window.__codePrimitiveBootError = String((error && error.message) || error);\n  }\n})();`;
}

/** Build the `srcdoc` used by the sandboxed iframe. */
export function buildCodePrimitiveDocument(
  input: CodePrimitiveDocumentInput,
): string {
  const title = escapeInlineScript(input.title ?? 'Code primitive');
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}" />
<title>${title}</title>
<style>
  html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }
  #stage { display: block; width: 100%; height: 100%; }
</style>
</head>
<body>
<canvas id="stage" width="1280" height="720"></canvas>
<script>${DETERMINISM_BOOTSTRAP}</script>
<script>${escapeInlineScript(wrapAuthorSource(input.source))}</script>
<script>${RUNTIME_BOOTSTRAP}</script>
</body>
</html>`;
}

/** Stable 32-bit seed derived from a frame cache key. */
export function codePrimitiveSeed(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
