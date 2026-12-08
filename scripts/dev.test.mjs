import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { FRAMES } from '../judge/browser/measure.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { prove, startDevServer, stopOwnedChrome } from './dev.mjs';
import { chromeUp, profileDir, startChrome } from './lib/chrome.mjs';

const HERO = '[data-block-id="h1"]';
const HEADING = 'ui-field[data-key=heading] input';
const UNDO = 'ui-button[aria-label=Undo] [data-slot=button]';
const WIDTHS = [375, 430, 768, 1280, 1440];
let server;

before(async () => { server = await startDevServer(0); });
after(async () => { await server?.close(); });

const request = (path, init) => fetch(new URL(path, server.url), init);
const readHtml = async (path) => (await request(path)).text();
const draft = async () => (await request('/api/draft')).json();
const put = (value) => request('/api/draft', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value),
});
const reset = async () => (await request('/api/reset', { method: 'POST' })).json();

async function until(read, matches, description) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) assert.fail(`${description}: got ${JSON.stringify(actual)}`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

test('editor, BarkUI assets and script-free live page are served over HTTP', async () => {
  const res = await request('/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  const index = await res.text();
  assert.equal(await readHtml('/index.html'), index);
  assert.match(index, /<title>Agility — page editor<\/title>/);
  assert.match(index, /<script type="importmap">/);
  assert.match(index, /<bp-agility\b/);
  assert.match(index, /href="\/live"/);
  for (const part of ['button', 'segmented-control', 'toolbar', 'text-field', 'textarea']) {
    assert.ok(index.includes(`/barkui/parts/${part}/part.css`));
    assert.match((await request(`/barkui/parts/${part}/part.css`)).headers.get('content-type'), /^text\/css/);
  }
  assert.match((await request('/barkui/boot.js')).headers.get('content-type'), /^text\/javascript/);
  assert.match((await request('/src/element/bp-agility.js')).headers.get('content-type'), /^text\/javascript/);
  assert.equal((await request('/favicon.svg')).headers.get('content-type'), 'image/svg+xml');
  assert.equal((await request('/src/model/')).status, 404);
  assert.equal((await request('/barkui/..%2f..%2fpackage.json')).status, 404);

  const live = await request('/live');
  assert.equal(live.status, 200);
  const html = await live.text();
  assert.doesNotMatch(html, /<script\b/i);
  assert.match(html, /data-skin="neutral" data-color-scheme="light"/);
  assert.match(html, /<section data-section="s1" data-slot="agility-canvas"/);
  assert.match(html, /<h1 data-block="h1">Welcome<\/h1>/);
  assert.match(html, /<p data-block="p1">Start with a shape\./);
  assert.match(html, /<figure><img data-block="img" .*alt="A triangle centered on a plain background\."/);
  assert.match(html, /<figcaption>A study in simple shapes\.<\/figcaption>/);
  assert.match(html, /<a data-block="a1" data-slot="agility-action" href="#s1">Return to the top<\/a>/);
  assert.match(html, /@media \(min-width:768px\)/);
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

test('real Chrome edits, drags, undoes and proves the page at five widths', { timeout: 150000 }, async (t) => {
  const port = 20500 + (process.pid % 1500);
  assert.equal(await chromeUp(port), false, `CDP port ${port} is already in use`);
  let pid, tab;
  try {
    pid = await startChrome(port);
    tab = await openTab(port);
    await tab.send('Page.enable');
    await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.pageErrors = [];
      window.addEventListener('error', (e) => pageErrors.push(e.message || e.target?.outerHTML), true);
      window.addEventListener('unhandledrejection', (e) => pageErrors.push(String(e.reason)));
      const original = console.error;
      console.error = (...args) => { pageErrors.push(args.map(String).join(' ')); original(...args); };
    ` });
    const metrics = (width) => tab.send('Emulation.setDeviceMetricsOverride',
      { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    const navigate = async (path) => {
      const url = new URL(path, server.url).href;
      const nav = await tab.send('Page.navigate', { url });
      assert.equal(nav.errorText, undefined);
      await until(() => tab.evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`)
        .catch(() => false), Boolean, 'page loaded');
    };
    await metrics(1280);
    await navigate('/');
    await until(() => tab.evaluate(`document.querySelector('${HERO} h1')?.textContent`),
      (text) => text === 'Welcome', 'editor rendered');
    assert.equal(await tab.evaluate(`document.querySelector('[data-block-id=img]').getAttribute('aria-label')`),
      'Figure');
    assert.equal(await tab.evaluate(`['ui-button','ui-field','ui-input','ui-textarea'].every(
      (tag) => Boolean(customElements.get(tag)))`), true);

    await tab.click(HERO);
    assert.equal(await tab.evaluate(`document.querySelector('${HEADING}').value`), 'Welcome');
    const clickApply = () => tab.click('#apply button');
    await tab.click(HEADING);
    await tab.send('Input.dispatchKeyEvent', { type: 'keyDown', commands: ['selectAll', 'deleteBackward'] });
    assert.equal(await tab.evaluate(`document.querySelector('${HEADING}').value`), '');
    await clickApply();
    assert.equal(await tab.evaluate(`document.querySelector('#form-error').textContent`),
      'Fix the marked field before applying.');
    await tab.send('Input.insertText', { text: 'Edited welcome' });
    await clickApply();
    await until(draft, (value) => value.section.blocks[0].heading === 'Edited welcome', 'heading saved');
    assert.match(await readHtml('/live'), /<h1 data-block="h1">Edited welcome<\/h1>/);
    await until(() => tab.evaluate(`!document.querySelector('bp-agility').readOnly
      && document.querySelector('${HERO} h1').textContent === 'Edited welcome'`), Boolean, 'editor updated');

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
    const area = ({ section }) => section.layout.frames.wide.places.h1.area.join(',');
    await until(draft, (value) => area(value) === '1,3,4,13', 'drag saved');
    await until(() => tab.evaluate(`!document.querySelector('${UNDO}').hasAttribute('data-disabled')`),
      Boolean, 'Undo enabled');
    await tab.click(UNDO);
    const undone = await until(draft, (value) => area(value) === '1,2,4,12', 'undo saved');
    assert.equal(undone.section.blocks[0].heading, 'Edited welcome');

    await until(() => tab.evaluate(`!document.querySelector('#check').hasAttribute('disabled')`),
      Boolean, 'Check page enabled');
    await tab.click('#check button');
    assert.equal(await tab.evaluate(`document.querySelector('#check button').hasAttribute('data-pending')`), true);
    const summary = () => tab.evaluate('document.querySelector("#proof-summary").textContent');
    assert.equal(await until(summary, (s) => s && !s.startsWith('Checking'), 'proof summary'), 'Clean at 5 widths');
    // The horizontal-scroll law also requires the 320px frame.
    const frames = [FRAMES[0], ...FRAMES.map((frame, i) => ({ ...frame, w: WIDTHS[i] }))];
    const { bundle, liveUrl } = await prove(new URL(server.url).origin, undone, frames);
    assert.equal(liveUrl, new URL('/live', server.url).href);
    assert.equal(bundle.rev, undone.rev);
    assert.equal(bundle.status, 'pass', JSON.stringify(bundle));
    assert.deepEqual(bundle.outline, [{ level: 1, text: 'Edited welcome' }]);
    assert.deepEqual(bundle.reading_order, ['h1', 'p1', 'img', 'a1']);
    const diffs = bundle.diffs.map(({ width, changed_px }) => [width, changed_px]);
    assert.deepEqual(diffs, [320, ...WIDTHS].map((width) => [width, 0]));
    t.diagnostic(`changed_px by width: ${JSON.stringify(diffs)}`);
    const boxes = Object.values(bundle.boxes).flatMap((frame) => Object.values(frame));
    assert.equal(boxes.length, frames.length);
    assert.ok(boxes.every((width) => width.length === 4 && width.every((box) => box.w > 0 && box.h > 0)));
    assert.deepEqual(await tab.evaluate('window.pageErrors'), []);

    await metrics(767);
    await navigate('/live');
    assert.equal(await tab.evaluate('document.querySelectorAll("script").length'), 0);
    assert.equal(await tab.evaluate('document.querySelector("[data-block=h1]").textContent'), 'Edited welcome');
    const cols = () => tab.evaluate(`getComputedStyle(document.querySelector('[data-section]'))
      .gridTemplateColumns.split(' ').length`);
    assert.equal(await cols(), 8);
    await metrics(768);
    assert.equal(await cols(), 24);
    await navigate('/live?frame=compact');
    assert.equal(await cols(), 8);
    assert.deepEqual(await tab.evaluate('window.pageErrors'), []);
  } finally {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); }
  }
  assert.equal(await chromeUp(port), false);
  assert.equal(existsSync(profileDir(port)), false);
});
