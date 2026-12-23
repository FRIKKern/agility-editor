import { deepEqual, equal, fail, match } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { FRAMES } from '../judge/browser/measure.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort, pressInView } from '../test-support/chrome-env.mjs';
import { OPEN_DETAILS } from '../test-support/details.mjs';
import { devTestServer } from '../test-support/dev-test-server.mjs';
import { prove } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const UNDO = 'ui-button[aria-label=Undo] [data-slot=button]';
const WIDTHS = [375, 430, 768, 1280, 1440];
// Scroll law: 320px.
const FRAMES_TO_TEST = [FRAMES[0], ...FRAMES.map((frame, i) => ({ ...frame, w: WIDTHS[i] }))];
let proof, proofPort;
const server = devTestServer(async (origin, draft) =>
  (proof = await prove(origin, draft, FRAMES_TO_TEST, proofPort)));
const { draft, put, readHtml } = server;

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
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
  pid = await startTestChrome(t, port);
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
  // In an article less than 80 px to the side is a slip of the hand: as many columns as it takes to come past that.
  const past = Math.floor(80 / position.track) + 1, aside = `1,${5 + past},4,${21 + past}`;
  const mouse = (type, tracks, buttons) => send('Input.dispatchMouseEvent', {
    type, x: position.x + position.track * tracks, y: position.y, buttons,
    button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1,
  });
  await mouse('mouseMoved', 0, 0);
  await mouse('mousePressed', 0, 1);
  await mouse('mouseMoved', past, 1);
  await mouse('mouseReleased', past, 0);
  const text = (selector) => evaluate(`${query(selector)}.textContent`);
  const fill = (key, value) => evaluate(`Object.assign(${query(`[name=${key}]`)}, { value: ${JSON.stringify(value)} })
    .dispatchEvent(new Event('input'))`);
  const apply = () => pressInView(tab, '[aria-label=Apply] [data-slot=button]', 'nearest');
  const at = ({ section }) => section.layout.frames.wide.places.h1.area.join(',');
  const heading = ({ section }) => section.blocks[0].heading;
  const saved = async (matches) => {
    const value = await until(draft, matches);
    await ready();
    return value;
  };

  const moved = await saved((value) => at(value) === aside);
  // The heading's words and Apply are in the panel's form, which the author opens. It stays open from block to block.
  await evaluate(OPEN_DETAILS);
  await fill('heading', '');
  await apply();
  equal(await text('[data-slot=agility-block-errors]'), 'Fix the marked field before applying.');
  deepEqual(await draft(), moved);
  await fill('heading', 'Edited welcome');
  await fill('level', 2);
  await apply();
  const edited = await saved((value) => heading(value) === 'Edited welcome');
  equal(at(edited), aside);
  match(await readHtml(), /<h2 data-block="h1" dir="auto" style="[^"]*--agility-type-h2\)\);">Edited welcome<\/h2>/);
  await click(UNDO);
  const undone = await saved((value) => heading(value) === 'Welcome');
  equal(at(undone), aside);
  await click(UNDO);
  equal(heading(await saved((value) => at(value) === '1,5,4,21')), 'Welcome');

  await click('[data-block-id=a1]');
  const beforeLink = await draft();
  await fill('href', '/two words');
  await apply();
  match(await text(':has(> [name=href]) ~ ui-field-error'), /^Check this address for spaces/);
  deepEqual(await draft(), beforeLink);
  await fill('href', '/two%20words');
  await fill('label', 'Return to the top to read the story from the beginning');
  await apply();
  const linked = await saved(({ section }) => section.blocks[3].href === '/two%20words');

  const check = async () => {
    // Applying the link reveals its canvas block. Bring the header back before the coordinate click.
    await evaluate(`${query('#check button')}.scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
    await click('#check button');
    equal(await evaluate(`${query('#check button')}.hasAttribute('data-pending')`), true);
    return until(() => text('#proof-summary'), (s) => s && !s.startsWith('Checking'));
  };
  equal(await check(), 'The live page matches the canvas at all 5 widths.');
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
  for (const [level, total] of [[1, '1 issue needs'], [3, '2 issues need']]) {
    section.blocks[0].level = level;
    equal((await put(section)).status, 200);
    await navigate('/');
    await ready();
    match(await check(), RegExp(`^The live page matches the .+\\. ${total} a fix before`));
    equal((await text('#proof-issues')).includes('“Welcome” starts at level 3'), level === 3);
  }
});
