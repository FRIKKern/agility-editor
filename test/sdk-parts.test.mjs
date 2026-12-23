// What a host with a bundler imports beside the editor: the BarkUI parts and their styles. They are what BarkUI itself
// names for the parts the editor uses, and no element of the editor is left without its part.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { USED } from '../src/element/host-check.js';
import { loadBarkuiAssets, PARTS, resolveAsset } from '../scripts/lib/barkui-serve.mjs';

const root = new URL('../', import.meta.url), at = path => new URL(path, root);
const read = path => readFileSync(at(path), 'utf8');
// The no-ui-sdk check lets these two files name UI SDK, so any other line in them, comments aside, fails here.
const only = (path, line) => read(path).replace(/^\/\/.*$|\/\*[^]*?\*\//gm, '').split('\n').filter(Boolean).map(text => {
  const [, name] = line.exec(text) ?? [];
  ok(name, `${path}: ${text}`);
  return name;
});
const assets = loadBarkuiAssets(root.pathname, PARTS);

test('the parts file registers what BarkUI names for the parts the editor uses, and nothing else', () => {
  const names = text => [...text.matchAll(/^import ['"]([^'"]+)['"];$/gm)].map(([, name]) => name).sort();
  const asked = only('scripts/lib/sdk-parts.mjs', /^import '([^']+)';$/).sort();
  ok(asked.length >= PARTS.length);
  deepEqual(asked, names(assets.boot));
});

test('the console asks for every part the guide asks for, and nothing that the parts file lacks', () => {
  // `text-field` is a field with an input, and `toggle` comes with the toolbar.
  const listed = /loads these parts itself: ([^]*?)\. Without/.exec(read('docs/SDK.md'))?.[1].match(/[a-z-]+(?=`)/g) ?? [];
  const wanted = listed.flatMap(name => name === 'text-field' ? ['ui-field', 'ui-input'] : [`ui-${name}`]);
  ok(listed.length > 8);
  deepEqual([...USED].sort(), wanted.sort());
  const names = [...read('scripts/lib/sdk-parts.mjs').matchAll(/web\/([a-z-]+)'/g)].map(([, name]) => `ui-${name}`);
  deepEqual(USED.filter(name => !names.includes(name)), []);
});

test('the styles file has the same sheets as editorAssets(), in the same order', () => {
  const file = at('scripts/lib/sdk-parts.css');
  const sheets = only('scripts/lib/sdk-parts.css', /^@import "([^"]+)";$/)
    .map(name => readFileSync(new URL(name, file), 'utf8'));
  equal(sheets.length, assets.css.length);
  assets.css.forEach((url, i) => {
    const served = resolveAsset(assets, url).body.toString();
    // The server adds the light paper colour to BarkUI's tokens. Without it the paper is the ground's own colour.
    ok(url.endsWith('/tokens.css') ? served.startsWith(sheets[i]) : served === sheets[i], url);
  });
});

test('after the import, every BarkUI element in a mounted editor has its part', async t => {
  const { window } = new JSDOM('<main></main>', { url: 'https://host.example/', pretendToBeVisual: true });
  t.after(() => window.close());
  for (const name of Object.getOwnPropertyNames(window)) {
    if (!(name in globalThis) && /^[A-Z]|^(document|customElements|getComputedStyle)$/.test(name)) {
      globalThis[name] = window[name];
    }
  }
  Object.assign(globalThis, { window, document: window.document, Event: window.Event, CustomEvent: window.CustomEvent,
    CSS: { escape: id => id } });
  const { mountAgilityEditor } = await import('@agility/editor');
  const app = await mountAgilityEditor(window.document.querySelector('main'));
  const used = [...new Set([...window.document.querySelectorAll('*')].map(node => node.localName))]
    .filter(name => name.startsWith('ui-'));
  const missing = () => used.filter(name => !window.customElements.get(name));
  ok(used.length > 9);
  deepEqual(missing(), used, 'the editor alone registers none');
  // jsdom can't run the parts themselves: it has no form values for elements of one's own.
  app.destroy();
  await import('@agility/editor/parts');
  deepEqual(missing(), []);
  deepEqual(USED.filter(name => !window.customElements.get(name)), []);
});
