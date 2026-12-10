import { deepEqual, doesNotMatch, equal, fail, match, ok, rejects } from 'node:assert/strict';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { after, before, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { FRAMES } from '../judge/browser/measure.mjs';
import clean from '../judge/mutations/clean/snapshot.json' with { type: 'json' };
import { openTab } from '../src/element/chrome-harness.mjs';
import { judgeLivePage, prove, startDevServer } from './dev.mjs';
import { PARTS } from './lib/barkui-parts.mjs';
import { freePort, useChrome } from '../test-support/chrome-env.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const UNDO = 'ui-button[aria-label=Undo] [data-slot=button]';
const WIDTHS = [375, 430, 768, 1280, 1440];
// Scroll law needs 320px.
const FRAMES_TO_TEST = [FRAMES[0], ...FRAMES.map((frame, i) => ({ ...frame, w: WIDTHS[i] }))];
let server, proof, proofPort;

before(async () => {
  server = await startDevServer(0, async (origin, draft) =>
    (proof = await prove(origin, draft, FRAMES_TO_TEST, proofPort)));
});
after(() => server?.close());

const request = (path, init) => fetch(new URL(path, server.url), init);
const readHtml = async (path = '/live') => (await request(path)).text();
const draft = async () => (await request('/api/draft')).json();
const put = (value) => request('/api/draft', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value),
});
const post = (path) => request(path, { method: 'POST' });

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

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
    '<section data-section="s1" data-slot="agility-canvas"', '<h1 data-block="h1">Welcome</h1>',
    '<p data-block="p1">Start with a shape.', '<figcaption>A study in simple shapes.</figcaption>',
    '<a data-block="a1" data-slot="agility-action" href="#s1">Return to the top</a>', '@media (width >= 768px)',
    '@media (width < 768px)']) {
    ok(html.includes(s), s);
  }
  match(html, /<figure><img data-block="img" .*alt="A triangle centered on a plain background\."/);
  for (const [frame, cols] of [['compact', 8], ['wide', 24]]) {
    const fixed = await readHtml(`/live?frame=${frame}`);
    match(fixed, new RegExp(`--agility-cols:${cols}\\b`));
    doesNotMatch(fixed, /@media \(width [<>]=? 768px\)/);
  }
});

test('draft validation, escaping, revision fencing and reset', async () => {
  const initial = await draft();
  equal(initial.rev, '1');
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
  deepEqual(await res.json(), { section, fields: [], rev: '2' });
  equal((await put(initial)).status, 409);
  const live = await readHtml();
  match(live, /&lt;script&gt;test&lt;\/script&gt; &amp; &quot;text&quot;/);
  match(live, /data-slot="agility-action" href="#"/);
  doesNotMatch(live, /<script\b|javascript:/i);
  deepEqual(await (await post('/api/reset')).json(), { section: initial.section, fields: [], rev: '3' });
  match(await readHtml(), /<h1 data-block="h1">Welcome<\/h1>/);
});

test('proof returns 503 without Chrome', async (t) => {
  useChrome(t, '/nonexistent');
  const res = await post('/api/proof');
  equal(res.status, 503);
  deepEqual(await res.json(), { error: 'No Chrome binary found to measure proof.' });
});

for (const [index, dir] of ['editor-chrome', 'proof'].entries()) {
  test(`proof preserves startup error on ${dir} cleanup failure`, async (t) => {
    useChrome(t, '/usr/bin/false');
    const remove = fs.rm;
    const rm = t.mock.method(fs, 'rm', async (path, options) => {
      await remove(path, options);
      if (path.includes(`/agility-${dir}-`)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    });
    syncBuiltinESMExports();
    t.after(() => { rm.mock.restore(); syncBuiltinESMExports(); });
    const res = await post('/api/proof');
    equal(res.status, 500);
    equal(rm.mock.callCount(), 2);
    await rejects(rm.mock.calls[index].result, { code: 'EACCES' });
    match((await res.json()).error, /^headless Chrome on \d+ exited before it came up$/);
  });
}

test('Chrome undo and live proof', { timeout: 150000, skip: !findChrome() }, async (t) => {
  const port = await freePort();
  equal(await chromeUp(port), false);
  proofPort = port;
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); }
    equal(await chromeUp(port), false);
  });
  pid = await startChrome(port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const errors = window.pageErrors = [];
    addEventListener('error', (e) => errors.push(e.message || e.target?.outerHTML), true);
    addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
    console.error = (...args) => { errors.push(args.map(String).join(' ')); };
  ` });
  const metrics = (width) => send('Emulation.setDeviceMetricsOverride',
    { width, height: 1400, deviceScaleFactor: 1, mobile: false });
  const navigate = async (path) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    const loaded = `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`;
    await until(() => evaluate(loaded).catch(() => false), Boolean);
  };
  await metrics(1280);
  await navigate('/');
  const ready = () => until(() => evaluate(`${query('bp-agility')}.readOnly`), (locked) => !locked);
  await ready();

  const position = await evaluate(`(() => {
    scrollTo(0, 0);
    const { x, y, width, height } = ${query('[data-block-id=h1]')}.getBoundingClientRect();
    const style = getComputedStyle(${query('[data-slot=agility-canvas]')});
    return { x: x + width / 2, y: y + height / 2,
      track: parseFloat(style.gridTemplateColumns) + parseFloat(style.columnGap) };
  })()`);
  const mouse = (type, tracks, buttons) => send('Input.dispatchMouseEvent', {
    type, x: position.x + position.track * tracks, y: position.y, buttons,
    button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1,
  });
  await mouse('mouseMoved', 0, 0);
  await mouse('mousePressed', 0, 1);
  await mouse('mouseMoved', 1, 1);
  await mouse('mouseReleased', 1, 0);
  const text = (selector) => evaluate(`${query(selector)}.textContent`);
  const fill = (key, value) => evaluate(`Object.assign(${query(`[name=${key}]`)}, { value: ${JSON.stringify(value)} })
    .dispatchEvent(new Event('input'))`);
  const apply = () => click('[aria-label=Apply] [data-slot=button]');
  const at = ({ section }) => section.layout.frames.wide.places.h1.area.join(',');
  const heading = ({ section }) => section.blocks[0].heading;
  const saved = async (matches) => {
    const value = await until(draft, matches);
    await ready();
    return value;
  };

  const moved = await saved((value) => at(value) === '1,3,4,13');
  await fill('heading', '');
  await apply();
  equal(await text('[data-slot=agility-block-errors]'), 'Fix the marked field before applying.');
  deepEqual(await draft(), moved);
  await fill('heading', 'Edited welcome');
  await fill('level', 2);
  await apply();
  const edited = await saved((value) => heading(value) === 'Edited welcome');
  equal(at(edited), '1,3,4,13');
  match(await readHtml(), /<h2 data-block="h1">Edited welcome<\/h2>/);
  await click(UNDO);
  const undone = await saved((value) => heading(value) === 'Welcome');
  equal(at(undone), '1,3,4,13');
  await click(UNDO);
  equal(heading(await saved((value) => at(value) === '1,2,4,12')), 'Welcome');

  await click('[data-block-id=a1]');
  const beforeLink = await draft();
  await fill('href', '/two words');
  await apply();
  match(await text(':has(> [name=href]) ~ ui-field-error'), /^Link URL must start with #/);
  deepEqual(await draft(), beforeLink);
  await fill('href', '/two%20words');
  await fill('label', 'Return to the top to read the story from the beginning');
  await apply();
  const linked = await saved(({ section }) => section.blocks[3].href === '/two%20words');

  const check = async () => {
    await click('#check button');
    equal(await evaluate(`${query('#check button')}.hasAttribute('data-pending')`), true);
    return until(() => text('#proof-summary'), (s) => s && !s.startsWith('Checking'));
  };
  equal(await check(), 'Layout holds at all 5 widths.');
  const { bundle } = proof;
  equal(bundle.rev, linked.rev);
  deepEqual(bundle.reading_order, ['h1', 'p1', 'img', 'a1']);
  const diffs = bundle.diffs.map(({ width, changed_px }) => [width, changed_px]);
  deepEqual(diffs, [320, ...WIDTHS].map((width) => [width, 0]));
  t.diagnostic(`changed_px by width: ${JSON.stringify(diffs)}`);
  deepEqual(await evaluate('pageErrors'), []);

  await metrics(767);
  await navigate('/live');
  const cols = () => evaluate(`getComputedStyle(${query('[data-section]')})
    .gridTemplateColumns.split(' ').length`);
  equal(await cols(), 8);
  await metrics(768);
  equal(await cols(), 24);
  await navigate('/live?frame=compact');
  equal(await cols(), 8);
  deepEqual(await evaluate('pageErrors'), []);

  const { section } = linked;
  section.blocks[2].alt = '';
  for (const [level, total, pronoun] of [[1, '1 warning', 'it'], [3, '2 warnings', 'them']]) {
    section.blocks[0].level = level;
    equal((await put(section)).status, 200);
    await navigate('/');
    await ready();
    equal(await check(), `Blocked: ${total} found. Fix ${pronoun} and check again.`);
    ok((await text('#proof-warnings')).startsWith(`${total}: `));
  }
});
