import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import fs from 'node:fs';
import promises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import clean from '../judge/mutations/clean/snapshot.json' with { type: 'json' };
import { useChrome } from '../test-support/chrome-env.mjs';
import { devTestServer } from '../test-support/dev-test-server.mjs';
import { judgeLivePage, startDevServer } from './dev.mjs';
import { PARTS } from './lib/barkui-parts.mjs';
import { resolveAsset } from './lib/barkui-serve.mjs';
import { NO_BROWSER_MARKERS } from './lib/no-browser.mjs';

const server = devTestServer();
const { request, readHtml, draft, put, post } = server;

test('empty alt needs decoration', () => {
  const snapshot = structuredClone(clean);
  const image = snapshot.blocks[1];
  image.alt = '';
  for (const [decorative, faults] of [['yes', 0], [true, 0], ['no', 1], [undefined, 1]]) {
    const section = { id: image.section, blocks: [{ id: image.id, type: 'figure', decorative }] };
    const { status, laws } = judgeLivePage(snapshot, section);
    equal(status, faults ? 'fail' : 'pass');
    equal(laws.find(({ id }) => id === 'missing-alt').measured, faults);
  }
});

test('HTTP serves the editor, assets and script-free live page', async () => {
  const res = await request('/');
  equal(res.status, 200);
  match(res.headers.get('content-type'), /^text\/html/);
  const index = await res.text();
  equal(await readHtml('/index.html'), index);
  for (const s of ['<title>Agility — page editor</title>', '<script type="importmap">', '<bp-agility ',
    'href="/live"']) {
    ok(index.includes(s), s);
  }
  const type = async (path) => (await request(path)).headers.get('content-type');
  for (const part of PARTS) {
    const path = `/barkui/parts/${part}/part.css`;
    ok(index.includes(path));
    match(await type(path), /^text\/css/);
  }
  match(await type('/barkui/boot.js'), /^text\/javascript/);
  match(await type('/src/element/bp-agility.js'), /^text\/javascript/);
  equal(await type('/favicon.svg'), 'image/svg+xml');
  equal((await request('/src/model/')).status, 404);
  equal((await request('/barkui/..%2f..%2fpackage.json')).status, 404);

  const live = await request('/live');
  equal(live.status, 200);
  const html = await live.text();
  doesNotMatch(html, /<script\b|text-wrap:\s*pretty/i);
  for (const s of ['data-skin="neutral" data-color-scheme="system"',
    '<section data-section="s1" data-slot="agility-canvas"',
    '<h1 data-block="h1" dir="auto" style="line-height: 1.18; font-size: var(',
    '17cqi, var(--agility-type-h1));">Welcome</h1>',
    '<p data-block="p1" dir="auto">Start with a shape.',
    '<figcaption dir="auto">A study in simple shapes.</figcaption>',
    '<a data-block="a1" data-slot="agility-action" dir="auto" href="#">Return to the top</a>',
    '@container page (width >= 48em)']) {
    ok(html.includes(s), s);
  }
  match(html, /<figure><img data-block="img" .*alt="A triangle centered on a plain background\."/);
  for (const [frame, cols] of [['compact', 8], ['wide', 24]]) {
    const fixed = await readHtml(`/live?frame=${frame}`);
    match(fixed, new RegExp(`--agility-cols:${cols}\\b`));
    doesNotMatch(fixed, /@container \(width/);
  }
});

test('Chrome keeps the editor\'s files only in a CI test, and never the page or the draft', async (t) => {
  const before = process.env.AGILITY_KEEP_FILES;
  t.after(() => {
    if (before === undefined) delete process.env.AGILITY_KEEP_FILES; else process.env.AGILITY_KEEP_FILES = before;
  });
  const file = '/src/element/bp-agility.js';
  const own = (/** @type {any} */ assets, /** @type {string} */ path) => resolveAsset(assets, path);
  const ways = /** @type {[string, typeof resolveAsset | undefined, string][]} */ ([['1', undefined, 'max-age=3600'],
    ['1', own, 'no-store'], ['', undefined, 'no-store']]);
  for (const [keep, readAsset, expected] of ways) {
    process.env.AGILITY_KEEP_FILES = keep;
    const { url, close } = await startDevServer(0, undefined, readAsset);
    try {
      const sent = async (/** @type {string} */ path) => (await fetch(new URL(path, url))).headers.get('cache-control');
      equal(await sent(file), expected);
      for (const path of ['/', '/live', '/api/draft']) equal(await sent(path), 'no-store', path);
    } finally { await close(); }
  }
});

test('draft validation, escaping, revision fencing and reset', async () => {
  const initial = await draft(), { fresh, ...back } = initial;
  deepEqual([initial.rev, fresh], ['1', true]);
  for (const body of [{ section: {} }, { section: { ...initial.section, blocks: [null] } },
    { section: { ...initial.section, layout: { ...initial.section.layout, frames: {} } } }]) {
    const res = await put(body);
    equal(res.status, 400);
    equal(typeof (await res.json()).error, 'string');
  }
  equal((await request('/api/draft', { method: 'PUT', body: '{' })).status, 400);
  deepEqual(await draft(), initial);
  const section = structuredClone(initial.section);
  section.blocks[0].heading = '<script>test</script> & "text"';
  section.blocks[3].href = 'javascript:alert(1)';
  const res = await put({ section, rev: initial.rev });
  equal(res.status, 200);
  deepEqual(await res.json(), { section, fields: [], rev: '2', start: false });
  equal((await put(initial)).status, 409);
  const live = await readHtml();
  match(live, /&lt;script&gt;test&lt;\/script&gt; &amp; &quot;text&quot;/);
  doesNotMatch(live, /data-block="a1"|<script\b|javascript:/i);
  // A reset is fenced on its rev as a save is: a stale one is refused and changes nothing; one without rev still works.
  const reset = (/** @type {string} */ body) => request('/api/reset', { method: 'POST', body });
  equal((await reset('{')).status, 400);
  equal((await reset(JSON.stringify({ rev: initial.rev }))).status, 409);
  equal((await draft()).rev, '2');
  deepEqual(await (await reset(JSON.stringify({ rev: '2' }))).json(), { ...back, rev: '3' });
  deepEqual(await (await post('/api/reset')).json(), { ...back, rev: '4' });
  match(await readHtml(), /<h1 data-block="h1" dir="auto" style="[^"]*--agility-type-h1\)\);">Welcome<\/h1>/);
});

// Another site open in the developer's browser must not reset or save the draft: a browser write (it always sends
// Origin) needs this server's own origin and JSON, and is refused before the draft is read. A script sends no Origin.
test('a browser write from another site, or not sent as JSON, is refused and changes nothing', async (t) => {
  useChrome(t, '/nonexistent');
  const own = new URL(server.url).origin, JSON_TYPE = 'application/json';
  const initial = await draft();
  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Kept';
  equal((await put({ section })).status, 200);
  const before = await draft();
  for (const [path, origin, type, method] of [['/api/reset', 'http://evil.example', JSON_TYPE],
    ['/api/draft', 'http://evil.example', JSON_TYPE, 'PUT'], ['/api/proof', 'http://evil.example', JSON_TYPE],
    ['/api/reset', 'null', JSON_TYPE], ['/api/reset', 'http://127.0.0.1:1', JSON_TYPE],
    ['/api/reset', own, 'text/plain'], ['/api/reset', own], ['/api/draft', own, 'text/plain;charset=UTF-8', 'PUT']]) {
    const body = method ? JSON.stringify({ section: initial.section }) : undefined;
    const res = await request(path, { method: method ?? 'POST', body,
      headers: { origin, ...(type ? { 'content-type': type } : {}) } });
    equal(res.status, 403, `${method ?? 'POST'} ${path} from ${origin} as ${type}`);
    match((await res.json()).error, /\w/);
    deepEqual(await draft(), before);
  }
  const localhost = `http://localhost:${new URL(server.url).port}`;
  for (const headers of [{ origin: own, 'content-type': JSON_TYPE },
    { origin: localhost, 'content-type': 'application/json; charset=utf-8' }, {}]) {
    equal((await put({ section })).status, 200);
    const res = await request('/api/reset', { method: 'POST', headers });
    equal(res.status, 200, JSON.stringify(headers));
    equal((await res.json()).start, true);
  }
});

test('proof returns 503 without Chrome', async (t) => {
  useChrome(t, '/nonexistent');
  const res = await post('/api/proof');
  equal(res.status, 503);
  deepEqual(await res.json(), { error: 'Check page needs Chrome to measure the page, and none was found.' });
});

// A Chrome that doesn't start leaves a profile, and the proof has a folder of its own. The profile is removed first,
// and once more when that fails; then the folder, whatever became of the profile. The author is told why Chrome didn't
// start, not what was left.
const REMOVALS = { profile: ['profile', 'profile', 'proof'], proof: ['profile', 'proof'] };
for (const [failing, removals] of Object.entries(REMOVALS)) {
  test(`proof keeps startup error on ${failing} cleanup failure`, async (t) => {
    useChrome(t, '/usr/bin/false');
    const { existsSync, rmSync } = fs, { rm } = promises, tried = /** @type {string[]} */ ([]);
    /** Notes a removal, after it is done, and fails it when it is the one that must fail. */
    const removed = (/** @type {string} */ path) => {
      const which = path.includes('/agility-proof-') ? 'proof'
        : path.includes('/agility-editor-chrome-owned-') && 'profile';
      if (which) tried.push(which);
      if (which === failing) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    };
    const mocks = [
      t.mock.method(fs, 'rmSync', (path, options) => { rmSync(path, options); removed(path); }),
      t.mock.method(promises, 'rm', async (path, options) => { await rm(path, options); removed(path); }),
      // No browser starts here, so a machine marked for none runs this too.
      t.mock.method(fs, 'existsSync', (path) => !NO_BROWSER_MARKERS.includes(path) && existsSync(path)),
    ];
    syncBuiltinESMExports();
    t.after(() => { for (const { mock } of mocks) mock.restore(); syncBuiltinESMExports(); });
    const res = await post('/api/proof');
    equal(res.status, 500);
    deepEqual(tried, removals);
    match((await res.json()).detail, /^headless Chrome on \d+ exited before it came up$/);
  });
}
