import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { readBands } from '../src/ops/tui-bands.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { columnDraft } from '../test-support/column-draft.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_COLUMNS_CAPTURES;
const STACK = 'Web placement becomes a single-column stack.';
const METRICS = ['00%', '0 min', '00'];
const TUI = '#tui-preview pre';
const query = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (matches(value)) return value;
    if (Date.now() >= deadline) fail(`Unexpected value: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

// Where each block's words sit in the email as a reader's mail app lays it out: [left, top, bottom, right] per block
// id, and under `wide` how far the message runs past the screen.
const MAIL_BOXES = `(async () => {
  const doc = await ${mailCopyIn()};
  if (!doc) return null;
  const { scrollWidth, clientWidth } = doc.documentElement;
  return Object.fromEntries([...doc.querySelectorAll('td[data-block-id]')].map((cell) => {
    const { left, top, bottom, right } = cell.getBoundingClientRect();
    return [cell.dataset.blockId, [left, top, bottom, right].map(Math.round)];
  }).concat([['wide', scrollWidth - clientWidth]]));
})()`;

test('a text and figure pair and a Metric strip stay side by side in Email and a wide Terminal', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  await columnDraft(server);
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const theme = (value) => send('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value }] });
  const open = async () => {
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete'
      && document.querySelector('bp-agility')?.readOnly === false`), Boolean);
  };
  const scroll = (selector) => evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
  const press = async (selector) => { await scroll(selector); await click(selector); };
  const choose = (surface) => press(`[data-slot=agility-surface-bar] [value=${surface}]`);
  const capture = async (name, selector) => {
    if (!CAPTURES) return;
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'start' })`);
    await setTimeout(300);
    const box = await evaluate(`(() => { const r = ${query(selector)}.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: Math.min(r.height, 1300) }; })()`);
    const shot = await send('Page.captureScreenshot',
      { format: 'png', captureBeyondViewport: true, clip: { ...box, scale: 1 } });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
  await theme('light');
  await open();

  // The two-column fixture wraps its paragraph without splitting a word or carrying a space onto a new row.
  const intro = '  Start with a shape. See how it fits on a wide or';
  const introRows = [[intro + ' compact page.'], [intro, '  compact page.'], [intro + ' compact', '  page.']];
  await choose('tui');
  for (const [index, cols] of [80, 100, 120].entries()) {
    if (cols !== 80) await press(`#tui-preview ui-segmented-control-item[value="${cols}"]`);
    const frame = await until(() => evaluate(`${query(TUI)}?.textContent`),
      (text) => text?.split('\n')[0].length === cols && text.includes('A study in simple shapes.'));
    const [, paragraph] = readBands(frame, cols, (code, path) => fail(`${code} at ${path}`));
    deepEqual(paragraph.rows.filter(Boolean), introRows[index], `paragraph rows at ${cols} columns`);
    const audit = await evaluate(`${query('#tui-preview [data-slot=agility-tui-audit]')}.textContent`);
    match(audit, /Keyboard order looks good\./);
    ok(!audit.includes('Terminal layout needs review'));
    await capture(`start-terminal-${cols}`, '#tui-preview');
  }
  await press('#tui-preview ui-segmented-control-item[value="80"]');
  await choose('web');

  // Add a Metric strip from the block palette, as an author would.
  const trigger = 'ui-popover[data-slot=agility-block-popover]:defined ui-popover-trigger:defined button';
  await until(() => evaluate(`!!${query(trigger)}`), Boolean);
  await press(trigger);
  const template = 'li[data-template-id=metric-strip] [data-slot=button]';
  await until(() => evaluate(`!!${query(template)}?.getClientRects().length`), Boolean);
  await press(template);
  const draft = () => fetch(new URL('/api/draft', server.url)).then((response) => response.json());
  const saved = await until(draft, ({ section }) => METRICS.every((words) =>
    section.blocks.some((block) => block.title === words)));
  const metrics = METRICS.map((words) => saved.section.blocks.find((block) => block.title === words).id);

  for (const scheme of ['light', 'dark']) {
    await theme(scheme);
    await open();
    await choose('email');
    const findings = await until(() => evaluate(`[...document.querySelectorAll(
      '#mail-preview :is([data-slot=agility-mail-findings], [data-slot=agility-surface-differences]) li')]
      .map((li) => li.innerText)`), (rows) => rows?.length > 0);
    ok(findings.every((row) => !row.includes(STACK)), 'Email lists no stack: its columns hold');

    // Desktop: the text and its figure share a top, the figure to the right; the metrics share one line.
    const desktop = await until(() => evaluate(MAIL_BOXES), (boxes) => boxes?.[metrics[2]]);
    equal(desktop.img[1], desktop.p1[1], 'the figure is level with its text');
    ok(desktop.img[0] > desktop.p1[0] + 200, 'the figure stands to the right of the text');
    deepEqual(metrics.map((id) => desktop[id][1]), metrics.map(() => desktop[metrics[0]][1]));
    ok(desktop[metrics[1]][0] > desktop[metrics[0]][0] && desktop[metrics[2]][0] > desktop[metrics[1]][0]);
    ok(desktop.a1[1] >= Math.max(desktop.p1[2], desktop.img[2]), 'the next block starts below the band');
    // The band is centred: 8 px each side in the preview's 568 px pane, as 24 px would be in a 600 px body.
    deepEqual([desktop.p1[0] - desktop.h1[0], desktop.h1[3] - desktop.img[3]], [8, 8], 'the band is centred');
    await capture(`email-desktop-1280-${scheme}`, '#mail-preview');

    // Mobile (375): the same columns wrap into one stack, in reading order.
    const frameWidth = () => evaluate(`${query('#mail-preview [data-slot=agility-mail-content] iframe')}.style.width`);
    await until(async () => {
      await press('#mail-preview ui-segmented-control-item[value=mobile]');
      return frameWidth();
    }, (width) => width === '375px');
    const mobile = await until(() => evaluate(MAIL_BOXES),
      (boxes) => boxes?.img && boxes.img[1] >= boxes.p1[2]);
    equal(mobile.img[0], mobile.p1[0], 'the figure stacks under its text, on the same left edge');
    for (const [index, id] of metrics.slice(1).entries())
      ok(mobile[id][1] >= mobile[metrics[index]][2], `${id} stacks under the metric before it`);
    await capture(`email-mobile-375-${scheme}`, '#mail-preview');
    // Narrower than any phone offered: a stacked column and its gutter still fit the screen.
    await evaluate(`${query('#mail-preview [data-slot=agility-mail-content] iframe')}.style.width = '300px'`);
    equal((await until(() => evaluate(MAIL_BOXES), (boxes) => boxes?.p1)).wide, 0, 'nothing runs past 300 px');
    await until(async () => {
      await press('#mail-preview ui-segmented-control-item[value=desktop]');
      return frameWidth();
    }, (width) => width === '600px');

    // Terminal: one stack at 80 characters, side by side at 120.
    await choose('tui');
    const at80 = await until(() => evaluate(`${query(TUI)}?.textContent`),
      (frame) => frame?.includes('Say what this figure counts'));
    ok(at80.split('\n').every((line) => !/[┐┓] {2}[┌┏]/u.test(line)), 'no columns at 80');
    ok(at80.split('\n').every((line) => line.length === 80));
    await capture(`terminal-80-${scheme}`, '#tui-preview');
    await press('#tui-preview ui-segmented-control-item[value="120"]');
    // The served start image draws as block art in its column once read (#375).
    const at120 = await until(() => evaluate(`${query(TUI)}?.textContent`),
      (frame) => frame?.split('\n')[0].length === 120 && frame.includes('▀'));
    const lines = at120.split('\n');
    match(lines.find((line) => line.includes('00%')) ?? '', /^│ {3}▌ 00% +│ {2}│ {3}▌ 0 min +│ {2}│ {3}▌ 00 +│$/);
    ok(lines.some((line) => /^│ {3}Start with a shape\..*│ {2}[│┃] {3}▀{24} +[│┃]$/u.test(line)), 'text by its art');
    // The differences are compared again for the new width when the page is idle.
    const differences = () => evaluate(`document.querySelector('#tui-preview [data-slot=agility-surface-differences]')
      ?.innerText ?? ''`);
    ok(!(await until(differences, (words) => words.includes('at 120 characters'))).includes(STACK),
      'Terminal at 120 lists no stack');
    await capture(`terminal-120-${scheme}`, '#tui-preview');
    await press('#tui-preview ui-segmented-control-item[value="80"]');
    await choose('web');
  }
});
