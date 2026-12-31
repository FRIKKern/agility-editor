// "+ Block" Basics in headless Chrome against the dev server: the one-block rows sit first, then two and three
// columns, then the Layouts, in the keyboard order they are drawn, inside a 375 px window in light and dark and a
// 320 px one at 200 % text, the last row in sight half shown; the filter hides a group with no match; and
// Enter on a basic saves one block at the article’s left edge with focus on it.
import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_PALETTE_CAPTURES;
const TRIGGER = '[data-slot=agility-block-popover] ui-popover-trigger:defined button';
const CONTENT = '[data-slot=agility-block-popover] ui-popover-content:defined';
const BASICS = ['heading', 'paragraph', 'image', 'quote', 'action'];
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches, what) {
  const deadline = Date.now() + 20000;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (matches(value)) return value;
    if (Date.now() >= deadline) fail(`${what}: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

test('Basics: one-block buttons first, in keyboard order, filtered by group, and aligned with the article', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  const chrome = startTestChrome(t, port);
  /** @type {Awaited<ReturnType<typeof openTab>> | undefined} */ let tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await server.close(); }
  });
  await chrome;
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  tab = await openTab(port, { timeoutMs: 60000 });
  const { send, evaluate, click, key } = tab;
  const draft = () => fetch(new URL('/api/draft', server.url)).then((response) => response.json());

  /** Opens the palette on the starting page, or on `section` sent as the draft, at `font` px text. */
  async function load(width, scheme, section = null, font = 16) {
    const reset = await fetch(new URL('/api/reset', server.url), { method: 'POST' });
    let { rev } = await reset.json();
    if (section) {
      const put = await fetch(new URL('/api/draft', server.url), {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ section, rev }),
      });
      ({ rev } = await put.json());
    }
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    let previous;
    await until(() => evaluate(`(() => {
      const editor = document.querySelector('bp-agility');
      const trigger = ${q(TRIGGER)};
      const parity = document.querySelector('[data-slot=agility-surface-parity]');
      const status = parity?.querySelector('[data-surface=tui]')?.dataset.parity;
      // an empty page has nothing for the surface checks to read
      const checked = ${Boolean(section)} || (status && status !== 'unchecked' && !parity.hasAttribute('aria-busy'));
      if (document.readyState !== 'complete' || editor?.rev !== ${JSON.stringify(rev)} || editor.readOnly
        || !checked || !${q(CONTENT)}) return null;
      trigger.scrollIntoView({ block: 'center' });
      const { x, y, width, height } = trigger.getBoundingClientRect();
      return trigger.contains(document.elementFromPoint(x + width / 2, y + height / 2)) ? [x, y].join() : null;
    })()`), (bounds) => {
      const stable = bounds && bounds === previous;
      previous = bounds;
      return stable;
    }, 'the editor and its "+ Block" did not become ready');
    await click(TRIGGER);
    await until(() => evaluate(`${q(TRIGGER)}.getAttribute('aria-expanded') === 'true'
      && document.activeElement?.matches('${CONTENT} input[type=search]')`), Boolean, 'the palette did not open');
  }

  /** What has focus: a template's id, or the control's name. */
  const focused = () => evaluate(`(() => {
    const active = document.activeElement;
    return active?.closest('[data-template-id]')?.dataset.templateId ?? active?.getAttribute('aria-label');
  })()`);
  const shown = () => evaluate(`[...document.querySelectorAll('${CONTENT} [data-template-id]')]
    .filter((item) => item.checkVisibility()).map((item) => item.dataset.templateId)`);

  const looks = /** @type {const} */ ([[1280, 'light', 16], [375, 'dark', 16], [320, 'light', 32]]);
  for (const [width, scheme, font] of looks) {
    await load(width, scheme, null, font);
    const look = await evaluate(`(() => {
      const content = ${q(CONTENT)};
      const box = (el) => el.getBoundingClientRect();
      const heads = [...content.querySelectorAll('[data-slot=agility-block-palette-group] h3')];
      const buttons = [...content.querySelectorAll('[data-group=basics] [data-slot=button]')].map(box);
      const last = [...content.querySelectorAll('li')].filter((row) => row.offsetTop < content.clientHeight).at(-1);
      return { headings: heads.map((node) => node.textContent),
        above: heads.every((node, i) => !i || box(heads[i - 1]).bottom <= box(node).top),
        half: Math.abs(last.offsetTop + last.offsetHeight / 2 - content.clientHeight) <= 1.5,
        inside: buttons.every((b) => b.left >= box(content).left && b.right <= box(content).right),
        fits: box(content).left >= 0 && box(content).right <= innerWidth && box(content).bottom <= innerHeight,
        scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
        sideways: document.documentElement.scrollWidth - innerWidth };
    })()`);
    deepEqual(look, { headings: ['Basics', 'Side by side', 'Layouts'], above: true, half: true, inside: true,
      fits: true, scheme, sideways: 0 }, `${width} ${scheme} ${font}px`);
    if (CAPTURES) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `palette-${width}-${font}-${scheme}.png`), Buffer.from(shot.data, 'base64'));
    }
    const order = [];
    for (let step = 0; step < 8; step++) {
      await key('Tab');
      order.push(await focused());
    }
    deepEqual(order, [...BASICS, 'two-columns', 'three-columns', 'hero'],
      `${width}: Tab goes from the filter through the basics, the columns, then the layouts`);
    await key('Escape');
  }

  await load(1280, 'light');
  await evaluate(`(() => {
    const input = ${q(`${CONTENT} input[type=search]`)};
    input.value = 'quo';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  deepEqual(await shown(), ['quote']);
  equal(await evaluate(`${q(`${CONTENT} [data-group=layouts]`)}.checkVisibility()`), false,
    'Layouts, with nothing left, is hidden');
  await evaluate(`(() => {
    const input = ${q(`${CONTENT} input[type=search]`)};
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  deepEqual((await shown()).slice(0, 5), BASICS);

  let saved;
  for (const kind of ['paragraph', 'heading', 'action']) {
    if (kind !== 'paragraph') await load(1280, 'light');
    const { rev } = await draft();
    for (let step = 0; step <= BASICS.indexOf(kind); step++) await key('Tab');
    equal(await focused(), kind);
    await key('Enter');
    saved = await until(draft, (d) => d?.rev !== rev, 'Enter on ' + kind + ' did not save');
    const id = kind + '-block-1';
    const added = saved.section.blocks.slice(4);
    deepEqual(added.map(block => [block.type, block.id]), [[kind, id]]);
    if (kind === 'paragraph') deepEqual(added, [{ type: kind, id, text: 'Write a paragraph.' }]);
    const { wide, compact } = saved.section.layout.frames;
    deepEqual([wide.places[id].area, compact.places[id].area],
      [[10, 5, 11, 21], [14, 1, 15, 9]], kind + ' fills one row aligned with the article');
    const target = `[data-block-id="${id}"]` + (kind === 'action' ? '' : ' [data-slot=agility-text]');
    await until(() => evaluate(`document.activeElement?.matches('${target}')`), Boolean,
      'focus did not land on the new ' + kind);
    equal(await evaluate(`${q(TRIGGER)}.getAttribute('aria-expanded')`), 'false');
    equal(await evaluate(`getComputedStyle(${q('[data-slot=agility-canvas]')}).rowGap`), '0px');
  }

  // Barkpark has no verb that adds into an empty section yet: the refusal is in view at 375, above the list.
  const layout = structuredClone(saved.section.layout);
  for (const frame of Object.values(layout.frames)) frame.places = {};
  await load(375, 'dark', { ...saved.section, blocks: [], layout });
  const refusal = await until(() => evaluate(`(() => {
    const status = ${q(`${CONTENT} [role=status]`)};
    const { top, bottom } = status.getBoundingClientRect(), frame = ${q(CONTENT)}.getBoundingClientRect();
    return status.textContent && { words: status.textContent, inView: top >= frame.top && bottom <= frame.bottom };
  })()`), Boolean, 'no refusal on an empty page');
  const words = 'This page has no blocks, so there is nowhere to place one. '
    + 'Use Start again on the canvas for a page to write on.';
  deepEqual(refusal, { words, inView: true });
  const disabled = await evaluate(`[...document.querySelectorAll('${CONTENT} [data-group=basics] [data-slot=button]')]
    .map((button) => [button.closest('[data-template-id]').dataset.templateId, button.getAttribute('aria-disabled')])`);
  deepEqual(disabled, BASICS.map((id) => [id, 'true']));
  if (CAPTURES) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, 'palette-empty-375-dark.png'), Buffer.from(shot.data, 'base64'));
  }
});
