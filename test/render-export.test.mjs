// `@agility/editor/render`, as an app that installs the package gets it: a page and a site path are drawn in plain
// Node, a broken one is refused with its faults, and the editor's canvas, focus, history and panels aren't loaded. The
// sample in docs/SDK.md is run as it stands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url), RENDER = '@agility/editor/render';
const read = (/** @type {URL} */ url) => readFileSync(url, 'utf8');
const samples = [...read(new URL('docs/SDK.md', root)).matchAll(/```js\n([\s\S]*?)```/g)].map(([, code]) => code);
const sample = (/** @type {string} */ sign) => {
  const found = samples.filter((code) => code.includes(sign));
  assert.equal(found.length, 1, `one sample with ${sign}`);
  return found[0];
};
/** Runs code from the guide, its imports taken from `given`. @param {string} code
 * @param {Record<string, unknown>} given @param {string} gives */
const run = (code, given, gives) => new (Object.getPrototypeOf(async () => {}).constructor)(...Object.keys(given),
  `${code.replace(/^import .*$/gm, '')}\nreturn { ${gives} };`)(...Object.values(given));

/** Every file `entry` loads, by the imports in the code (comments name types in the same way, so they are blanked).
 * @param {URL} entry */
function loads(entry) {
  const found = new Set([entry.href]);
  for (const href of found) {
    const code = read(new URL(href)).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    for (const [, from, bare, late] of code.matchAll(
      /^(?:import|export)\b[^'"]*?\bfrom\s*'([^']+)'|^import\s*'([^']+)'|\bimport\(\s*([^)]*)\)/gm)) {
      const spec = from ?? bare ?? late;
      assert.match(spec, /^\.\.?\//, `${href} loads ${spec}, which is no file of this package`);
      found.add(new URL(spec, href).href);
    }
  }
  return [...found].map((href) => href.slice(root.href.length)).sort();
}

test('the sample in the guide draws the page and the site path, without a DOM', async () => {
  assert.equal(typeof document, 'undefined');
  assert.equal(typeof window, 'undefined');
  const render = await import(RENDER);
  assert.deepEqual(Object.keys(render).sort(), ['escapeHtml', 'loadSitePath', 'renderPageShape']);
  const { section } = await run(sample('const section ='), {}, 'section');
  const { page, drawn, response } = await run(sample('renderPageShape'), { ...render, section },
    'page, drawn, response');
  assert.equal(drawn.title, 'A day by the sea');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html/);
  for (const html of [page, await response.text()]) {
    assert.match(html, /<title>A day by the sea<\/title><style>[\s\S]+<\/style>/);
    assert.match(html, /<h1 [^>]*>A day by the sea<\/h1>[\s\S]*Take the first boat\./);
    assert.equal(html.match(/<\/style>/g)?.length, 1);
  }
});

test('a broken page or site is refused with its faults and nothing is drawn; what isn’t there is a 404', async () => {
  const { loadSitePath, renderPageShape } = await import(RENDER);
  const { section } = await run(sample('const section ='), {}, 'section');
  const page = { id: 'home', draft: false, rev: '1', updatedAt: null, sections: [section], fields: [],
    readingOrder: ['h1'] };
  const said = renderPageShape(page);
  assert.deepEqual([said.status, 'html' in said, said.findings.map((one) => one.path)], [422, false, ['readingOrder']]);
  assert.equal(renderPageShape(undefined).status, 422);
  assert.deepEqual(renderPageShape(null), { status: 404, findings: [] });

  const site = { type: 'site', id: 'my-site', baseUrl: 'https://example.org',
    pages: [{ id: 'home', path: '/', title: 'Home', sections: [section] }],
    redirects: [{ from: '/home', to: '/', status: 301 }] };
  const kinds = [];
  for (const path of ['/', '/home', '/sitemap.xml', '/nowhere']) {
    const { kind, status } = await loadSitePath(site, path);
    kinds.push([kind, status]);
  }
  assert.deepEqual(kinds, [['page', 200], ['redirect', 301], ['sitemap', 200], ['missing', 404]]);
  const broken = await loadSitePath({ ...site, baseUrl: 'example' }, '/');
  assert.deepEqual([broken.kind, broken.status, 'css' in broken], ['refused', 422, false]);
  assert.ok(broken.findings.length > 0);
  assert.equal((await loadSitePath(null, '/')).status, 422);
});

test('it loads no canvas, focus, history or panels, and every file it loads is in the package', () => {
  const files = loads(new URL(import.meta.resolve(RENDER)));
  assert.ok(files.length > 20, 'the files are found');
  assert.deepEqual(files.filter((file) => !/^src\/(?:model|ops|geometry|core|canvas)\/[a-z0-9-]+\.js$/.test(file)), []);
  // Files such as prose.js draw a block for the canvas too, next to its markup, and those functions come along unused.
  // What works on an open editor doesn't: it moves the focus or looks for it.
  const works = /\.focus\(|\.blur\b|\bactiveElement\b|\bnew \w*Observer\(/;
  assert.deepEqual(files.filter((file) => works.test(read(new URL(file, root)))), []);
  for (const file of ['grid.js', 'block-content.js', 'canvas-focus.js', 'end-text.js', 'text-edit.js'])
    assert.ok(!files.includes(`src/canvas/${file}`), file);
  const { files: packed } = JSON.parse(read(new URL('package.json', root)));
  assert.ok(packed.includes('src/**/*.js') && packed.includes('!src/**/*.test.js'));
  assert.deepEqual(files.filter((file) => file.endsWith('.test.js') || packed.includes(`!${file}`)), []);
});
