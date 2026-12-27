// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/check-names.mjs
// Adapted: reads src/, scripts/, judge/ and feel/ (not app/ and its pages); Node globals everywhere, browser ones only
// in the DOM layers; its text-script and -v parts dropped; parsing runs in scripts/lib/names-parse.mjs.
// Every name a module reads is declared in it, imported, or a known global, so a function that calls a name nothing
// declares is red here, before anything runs the line that would throw. Known globals: the language's and Node's
// everywhere, and BROWSER below only under src/canvas, src/chrome and src/element (the layers that touch the page).
// Each miss reads "file:line: name is used but not declared or imported".
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { codeFiles } from '../lib/ratchet.mjs';

const PARSE = fileURLToPath(new URL('../lib/names-parse.mjs', import.meta.url));
const DOM_LAYERS = /^src\/(canvas|chrome|element)\//, DOM_ONLY = 'src/canvas, src/chrome and src/element';
// The browser globals a DOM layer may read as bare names, each a real window member. Add a name only when it is a
// window member the code now reads, never to hush a name the code means to declare or import.
const BROWSER = new Set([
  // window, its objects and its numbers
  'window', 'document', 'navigator', 'location', 'history', 'performance', 'crypto', 'localStorage', 'sessionStorage',
  'indexedDB', 'innerWidth', 'innerHeight', 'scrollX', 'scrollY', 'devicePixelRatio', 'CSS', 'customElements',
  // window functions
  'addEventListener', 'removeEventListener', 'dispatchEvent', 'setTimeout', 'clearTimeout', 'setInterval',
  'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'queueMicrotask',
  'structuredClone', 'fetch', 'getComputedStyle', 'getSelection', 'matchMedia', 'scrollTo', 'createImageBitmap',
  'atob', 'btoa', 'reportError',
  // constructors
  'Event', 'CustomEvent', 'MouseEvent', 'PointerEvent', 'KeyboardEvent', 'CSSAnimation', 'CSSTransition',
  'DOMException', 'DOMParser', 'XMLSerializer', 'DOMPoint', 'DOMRect', 'Range', 'NodeFilter', 'MutationObserver',
  'ResizeObserver', 'IntersectionObserver', 'HTMLElement', 'Node', 'Element', 'Image', 'Audio', 'ImageData', 'Blob',
  'FormData', 'FileReader', 'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder', 'AbortController',
]);

export default {
  name: 'names',
  budgetMs: 10000,
  plantExpect: [/src\/geometry\/stray\.mjs:\d+: widthOf is used but not declared or imported/,
    /src\/geometry\/stray\.mjs:\d+: document is used but not declared or imported \(a browser global/,
    /scripts\/broken\.mjs:\d+: does not parse/],
  run(root) {
    const list = codeFiles(root, ['src', 'scripts', 'judge', 'feel']);
    if (!list.length) return { inputs: 0, failures: [] };
    const r = spawnSync(process.execPath, ['--expose-internals', '--no-warnings', PARSE, root, ...list],
      { encoding: 'utf8', timeout: 20000, maxBuffer: 64 * 1024 * 1024 });
    let out;
    try { out = JSON.parse(r.stdout); } catch {
      const why = r.error ? r.error.message : r.signal ? `ended by ${r.signal}` : `exit ${r.status}`;
      return { inputs: list.length, failures: [`the parser did not finish (${why}): ${(r.stderr || '').trim()}`] };
    }
    if (out.error) return { inputs: list.length, failures: [out.error] };
    const node = new Set(out.globals);
    const failures = [];
    for (const f of out.files) {
      if (f.error) { failures.push(`${f.file}:${f.line}: does not parse (${f.error})`); continue; }
      const dom = DOM_LAYERS.test(f.file);
      for (const { name, line } of f.free) {
        if (node.has(name) || (dom && BROWSER.has(name))) continue;
        const why = BROWSER.has(name) ? ` (a browser global, read only under ${DOM_ONLY})` : '';
        failures.push(`${f.file}:${line}: ${name} is used but not declared or imported${why}`);
      }
    }
    return { inputs: list.length, failures };
  },
};
