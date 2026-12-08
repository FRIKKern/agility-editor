import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { FRAMES } from '../judge/browser/measure.mjs';
import clean from '../judge/mutations/clean/snapshot.json' with { type: 'json' };
import { openTab } from '../src/element/chrome-harness.mjs';
import { judgeLivePage, prove, startDevServer } from './dev.mjs';
import { chromeUp, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const HERO = '[data-block-id="h1"]';
const UNDO = 'ui-button[aria-label=Undo] [data-slot=button]';
const WIDTHS = [375, 430, 768, 1280, 1440];
const PORT = 20500 + process.pid % 1500;
// The horizontal-scroll law also requires the 320px frame.
const FRAMES_TO_TEST = [FRAMES[0], ...FRAMES.map((frame, i) => ({ ...frame, w: WIDTHS[i] }))];
let server, proof;

before(async () => {
  server = await startDevServer(0, async (origin, draft) => {
    proof = await prove(origin, draft, FRAMES_TO_TEST, PORT);
    return proof;
  });
});
after(async () => { await server?.close(); });

const request = (path, init) => fetch(new URL(path, server.url), init);
const readHtml = async (path) => (await request(path)).text();
const draft = async () => (await request('/api/draft')).json();
const put = (value) => request('/api/draft', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value),
});
const reset = async () => (await request('/api/reset', { method: 'POST' })).json();

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) assert.fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

test('empty alt needs decoration', () => {
  const snapshot = structuredClone(clean);
  const image = snapshot.blocks[1];
  image.alt = '';
  for (const [decorative, faults] of [['yes', 0], [true, 0], ['no', 1], [undefined, 1]]) {
    const section = { id: image.section, blocks: [{ id: image.id, type: 'figure', decorative }] };
    const { status, laws } = judgeLivePage(snapshot, section);
    assert.equal(status, faults ? 'fail' : 'pass');
    assert.equal(laws.find(({ id }) => id === 'missing-alt').measured, faults);
  }
});

test('editor, BarkUI assets and script-free live page are served over HTTP', async () => {
  const res = await request('/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  const index = await res.text();
  assert.equal(await readHtml('/index.html'), index);
  for (const snippet of ['<title>Agility — page editor</title>', '<script type="importmap">', '<bp-agility ',
    'href="/live"']) assert.ok(index.includes(snippet), snippet);
  const type = async (path) => (await request(path)).headers.get('content-type');
  for (const part of ['button', 'segmented-control', 'toolbar', 'text-field', 'textarea']) {
    assert.ok(index.includes(`/barkui/parts/${part}/part.css`));
    assert.match(await type(`/barkui/parts/${part}/part.css`), /^text\/css/);
  }
  assert.match(await type('/barkui/boot.js'), /^text\/javascript/);
  assert.match(await type('/src/element/bp-agility.js'), /^text\/javascript/);
  assert.equal(await type('/favicon.svg'), 'image/svg+xml');
  assert.equal((await request('/src/model/')).status, 404);
  assert.equal((await request('/barkui/..%2f..%2fpackage.json')).status, 404);

  const live = await request('/live');
  assert.equal(live.status, 200);
  const html = await live.text();
  assert.doesNotMatch(html, /<script\b|text-wrap:\s*pretty/i);
  for (const snippet of ['data-skin="neutral" data-color-scheme="light"',
    '<section data-section="s1" data-slot="agility-canvas"', '<h1 data-block="h1">Welcome</h1>',
    '<p data-block="p1">Start with a shape.', '<figcaption>A study in simple shapes.</figcaption>',
    '<a data-block="a1" data-slot="agility-action" href="#s1">Return to the top</a>', '@media (min-width:768px)']) {
    assert.ok(html.includes(snippet), snippet);
  }
  assert.match(html, /<figure><img data-block="img" .*alt="A triangle centered on a plain background\."/);
  for (const [frame, cols] of [['compact', 8], ['wide', 24]]) {
    const fixed = await readHtml(`/live?frame=${frame}`);
    assert.match(fixed, new RegExp(`--agility-cols:${cols}\\b`));
    assert.doesNotMatch(fixed, /@media \(min-width:768px\)/);
  }
});

test('draft validation, escaping, revision fencing and reset', async () => {
  const initial = await draft();
  assert.equal(initial.rev, '1');
  for (const body of [{ section: {} }, { section: { ...initial.section, blocks: [null] } },
    { section: { ...initial.section, layout: { ...initial.section.layout, frames: {} } } }]) {
    const response = await put(body);
    assert.equal(response.status, 400);
    assert.equal(typeof (await response.json()).error, 'string');
  }
  assert.equal((await request('/api/draft', { method: 'PUT', body: '{' })).status, 400);
  assert.deepEqual(await draft(), initial);
  const section = structuredClone(initial.section);
  section.blocks[0].heading = '<script>test</script> & "text"';
  section.blocks[3].href = 'javascript:alert(1)';
  const response = await put({ section, rev: initial.rev });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { section, rev: '2' });
  const stale = await put({ section: initial.section, rev: initial.rev });
  assert.equal(stale.status, 409);
  const live = await readHtml('/live');
  assert.match(live, /&lt;script&gt;test&lt;\/script&gt; &amp; &quot;text&quot;/);
  assert.match(live, /data-slot="agility-action" href="#"/);
  assert.doesNotMatch(live, /<script\b|javascript:/i);
  assert.deepEqual(await reset(), { section: initial.section, rev: '3' });
  assert.match(await readHtml('/live'), /<h1 data-block="h1">Welcome<\/h1>/);
});

test('proof returns 503 when Chrome is unavailable', async () => {
  const previous = process.env.CHROME;
  process.env.CHROME = '/dev/null/missing-chrome';
  try {
    const response = await request('/api/proof', { method: 'POST' });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'No Chrome binary found to measure proof.' });
  } finally {
    if (previous === undefined) delete process.env.CHROME;
    else process.env.CHROME = previous;
  }
});

test('Chrome preserves undo across inspector edits and checks the live page', { timeout: 150000 }, async (t) => {
  assert.equal(await chromeUp(PORT), false);
  let pid, tab;
  try {
    pid = await startChrome(PORT);
    tab = await openTab(PORT);
    await tab.send('Page.enable');
    await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.pageErrors = [];
      window.addEventListener('error', (e) => pageErrors.push(e.message || e.target?.outerHTML), true);
      window.addEventListener('unhandledrejection', (e) => pageErrors.push(String(e.reason)));
      console.error = (...args) => { pageErrors.push(args.map(String).join(' ')); };
    ` });
    const metrics = (width) => tab.send('Emulation.setDeviceMetricsOverride',
      { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    const navigate = async (path) => {
      const url = new URL(path, server.url).href;
      const nav = await tab.send('Page.navigate', { url });
      assert.equal(nav.errorText, undefined);
      const loaded = `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`;
      await until(() => tab.evaluate(loaded).catch(() => false), Boolean);
    };
    await metrics(1280);
    await navigate('/');
    const ready = () => until(() => tab.evaluate('document.querySelector("bp-agility").readOnly'), (value) => !value);
    await ready();

    const position = await tab.evaluate(`(() => {
      scrollTo(0, 0);
      const hero = document.querySelector('${HERO}').getBoundingClientRect();
      const grid = document.querySelector('[data-slot=agility-canvas]');
      const style = getComputedStyle(grid);
      return { x: hero.x + hero.width / 2, y: hero.y + hero.height / 2,
        track: parseFloat(style.gridTemplateColumns) + parseFloat(style.columnGap) };
    })()`);
    const mouse = (type, tracks, buttons) => tab.send('Input.dispatchMouseEvent', {
      type, x: position.x + position.track * tracks, y: position.y, buttons,
      button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1,
    });
    await mouse('mouseMoved', 0, 0);
    await mouse('mousePressed', 0, 1);
    await mouse('mouseMoved', 1, 1);
    await mouse('mouseReleased', 1, 0);
    const text = (selector) => tab.evaluate(`document.querySelector('${selector}').textContent`);
    const fill = (key, value) => tab.evaluate(`document.querySelector('[data-key=${key}] input').value =
      ${JSON.stringify(value)}`);
    const apply = () => tab.click('#apply button');
    const at = ({ section }) => section.layout.frames.wide.places.h1.area.join(',');
    const heading = ({ section }) => section.blocks[0].heading;
    const saved = async (matches) => {
      const value = await until(draft, matches);
      await ready();
      return value;
    };

    await saved((value) => at(value) === '1,3,4,13');
    await fill('heading', '');
    await apply();
    assert.equal(await text('#form-error'), 'Fix the marked field before applying.');
    await fill('heading', 'Edited welcome');
    await fill('level', 2);
    await apply();
    const edited = await saved((value) => heading(value) === 'Edited welcome');
    assert.equal(at(edited), '1,3,4,13');
    assert.match(await readHtml('/live'), /<h2 data-block="h1">Edited welcome<\/h2>/);
    await tab.click(UNDO);
    const undone = await saved((value) => heading(value) === 'Welcome');
    assert.equal(at(undone), '1,3,4,13');
    await tab.click(UNDO);
    assert.equal(heading(await saved((value) => at(value) === '1,2,4,12')), 'Welcome');

    await tab.click('[data-block-id=a1]');
    const beforeLink = await draft();
    await fill('href', '/two words');
    await apply();
    assert.equal(await text('[data-key=href] ui-field-error'), 'Link URL cannot contain spaces.');
    assert.deepEqual(await draft(), beforeLink);
    await fill('href', '/two%20words');
    await fill('label', 'Return to the top to read the story from the beginning');
    await apply();
    const linked = await saved(({ section }) => section.blocks[3].href === '/two%20words');

    const check = async () => {
      await tab.click('#check button');
      assert.equal(await tab.evaluate('document.querySelector("#check button").hasAttribute("data-pending")'), true);
      return until(() => text('#proof-summary'), (s) => s && !s.startsWith('Checking'));
    };
    assert.equal(await check(), 'Clean at 5 widths');
    const { bundle } = proof;
    assert.equal(bundle.rev, linked.rev);
    assert.deepEqual(bundle.reading_order, ['h1', 'p1', 'img', 'a1']);
    const diffs = bundle.diffs.map(({ width, changed_px }) => [width, changed_px]);
    assert.deepEqual(diffs, [320, ...WIDTHS].map((width) => [width, 0]));
    t.diagnostic(`changed_px by width: ${JSON.stringify(diffs)}`);
    assert.deepEqual(await tab.evaluate('window.pageErrors'), []);

    await metrics(767);
    await navigate('/live');
    const cols = () => tab.evaluate(`getComputedStyle(document.querySelector('[data-section]'))
      .gridTemplateColumns.split(' ').length`);
    assert.equal(await cols(), 8);
    await metrics(768);
    assert.equal(await cols(), 24);
    await navigate('/live?frame=compact');
    assert.equal(await cols(), 8);
    assert.deepEqual(await tab.evaluate('window.pageErrors'), []);

    const { section } = linked;
    section.blocks[2].alt = '';
    for (const [level, total, pronoun] of [[1, '1 warning', 'it'], [3, '2 warnings', 'them']]) {
      section.blocks[0].level = level;
      assert.equal((await put(section)).status, 200);
      await navigate('/');
      await ready();
      assert.equal(await check(), `Blocked: ${total} found. Fix ${pronoun} and check again.`);
      assert.ok((await text('#proof-warnings')).startsWith(`${total}: `));
    }
  } finally {
    try { await tab?.close(); } finally { await stopOwnedChrome(PORT, pid); }
  }
  assert.equal(await chromeUp(PORT), false);
});
