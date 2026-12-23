import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { openTab } from '../src/element/chrome-harness.mjs';
import { readerGap } from '../src/model/bound-display.js';
import { createM1Page } from '../src/model/m1-page.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { everyBlockPage } from '../test-support/every-block-page.mjs';
import { startDevServer } from './dev.mjs';
import { startPage } from './lib/start-page.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const TOLERANCE = 1; // CSS px, including subpixel rounding.
const GRID = '[data-slot=agility-canvas]';
const LIVE = `main[data-live] ${GRID}`;
const EMPTY_CELLS = ['xq-video', ...['paragraph', 'heading', 'callout', 'quote', 'action', 'custom', 'list', 'cards']
  .map((type) => `xq-bare-${type}`)];

const layout = (selector) => `(async () => {
  await document.fonts.ready;
  const grid = document.querySelector(${JSON.stringify(selector)});
  if (!grid?.children.length) return null;
  await Promise.allSettled([...grid.querySelectorAll('img')].map((image) => image.decode()));
  const frame = (node) => {
    const style = getComputedStyle(node);
    return { border: [style.borderTopStyle, style.borderRightStyle, style.borderBottomStyle, style.borderLeftStyle],
      outline: style.outlineStyle, shadow: style.boxShadow, background: style.backgroundImage };
  };
  const blocks = [...grid.children].map((block) => {
    const style = getComputedStyle(block), box = block.getBoundingClientRect();
    // A block readers miss is an empty cell on the live page: no id, no content, no height.
    const content = block.firstElementChild?.getBoundingClientRect() ?? { height: 0 };
    return { id: block.dataset.blockId ?? block.querySelector('[data-block]')?.dataset.block ?? null,
      area: style.gridArea, z: style.zIndex, frame: frame(block), top: box.top, bottom: box.bottom,
      edges: [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth]
        .reduce((sum, value) => sum + parseFloat(value), 0),
      excess: box.height - content.height, quote: !!block.querySelector(':scope > blockquote') };
  });
  return { cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length, frame: frame(grid), blocks };
})()`;

test('/live keeps Web placement and fits its blocks to their content without editor frames', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate } = tab;
  const open = async (path, ready) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    const deadline = Date.now() + 15000;
    while (!(await evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'
      && (${ready})`).catch(() => false))) {
      ok(Date.now() < deadline, `${path} did not load`);
      await setTimeout(50);
    }
  };
  const noFrame = { border: ['none', 'none', 'none', 'none'], outline: 'none', shadow: 'none', background: 'none' };
  const placed = ({ cols, blocks }, gone = new Set()) =>
    [cols, blocks.map(({ id, area, z }) => [gone.has(id) ? null : id, area, z])];
  /** @type {[string, { section: any, fields: any[] }][]} */
  const drafts = [
    ['start', { section: startPage(), fields: [] }],
    ['columns', { section: createM1Page(), fields: [] }],
    ['every-block', everyBlockPage()],
  ];
  for (const [name, draft] of drafts) {
    const saved = await fetch(new URL('/api/draft', server.url), { method: 'PUT', body: JSON.stringify(draft) });
    equal(saved.status, 200);
    const gone = new Set(draft.section.blocks.filter((block) => readerGap(block, {}, draft.fields).message)
      .map(({ id }) => id));
    // Three of the page's own, and the five empty pictures of two and three columns.
    equal(gone.size, name === 'every-block' ? 8 : 0, `${name}: the blocks readers miss`);
    for (const [width, frame] of [[375, 'compact'], [1280, 'wide']]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await open('/', "document.querySelector('bp-agility')?.readOnly === false");
      await evaluate(`document.querySelector('bp-agility').frame = '${frame}'`);
      const canvas = await evaluate(layout(`bp-agility ${GRID}`));
      equal(canvas.blocks[0].frame.border[0], 'solid', `${name} ${width}: canvas reserves its hover edge`);
      if (name === 'start') {
        for (const block of canvas.blocks) {
          ok(Math.abs(block.excess - block.edges) <= TOLERANCE,
            `${width} ${block.id}: ${block.excess}px around the canvas content`);
        }
      }
      for (const theme of ['light', 'dark']) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        await open('/live', `!!document.querySelector('${LIVE} [data-block]')`);
        const live = await evaluate(layout(LIVE));
        const label = `${name} ${width} ${theme}`;
        const empty = new Set([...gone, ...EMPTY_CELLS]);
        deepEqual(placed(live), placed(canvas, empty), `${label}: order, columns and placement`);
        deepEqual(live.frame, noFrame, `${label}: the grid has no frame or guides`);
        for (const block of live.blocks) {
          deepEqual(block.frame, noFrame, `${label} ${block.id}: the block has no frame`);
          // Only a quote has air of its own (page-css.js quoteAirCss): one gap above and below, nothing else.
          if (block.quote) {
            ok(block.edges <= 32 && Math.abs(block.excess - block.edges) <= TOLERANCE,
              `${label} ${block.id}: ${block.excess}px over content, ${block.edges}px of it padding`);
          } else {
            ok(block.excess <= TOLERANCE, `${label} ${block.id}: ${block.excess}px over content`);
          }
        }
        equal(await evaluate(`document.querySelector('${LIVE} [data-resize], ${LIVE} [aria-selected]')`), null);
        if (name === 'start' || (name === 'columns' && frame === 'compact')) {
          for (const [index, block] of live.blocks.slice(1).entries()) {
            const gap = block.top - live.blocks[index].bottom;
            ok(gap >= 0 && gap <= 24, `${label} ${block.id}: ${gap}px from the previous block`);
          }
        }
      }
    }
  }

  // Beside a tall image, a Split feature's title and words sit together on the canvas and on /live.
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  const empty = { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } };
  const { section } = instantiateTemplate('split-feature', empty).state;
  const picture = `Object.assign(document.createElement('canvas'), { width: 1200, height: 800 }).toDataURL()`;
  const src = await evaluate(picture);
  Object.assign(section.blocks.at(-1), { src, alt: 'A wide picture' });
  const put = await fetch(new URL('/api/draft', server.url), { method: 'PUT', body: JSON.stringify({ section }) });
  equal(put.status, 200);
  await open('/', "document.querySelector('bp-agility')?.readOnly === false");
  await evaluate(`document.querySelector('bp-agility').frame = 'wide'`);
  const canvas = await evaluate(layout(`bp-agility ${GRID}`));
  await open('/live', `!!document.querySelector('${LIVE} [data-block]')`);
  for (const [where, { blocks }] of [['canvas', canvas], ['/live', await evaluate(layout(LIVE))]]) {
    const [title, words, image] = blocks.slice(-3);
    ok(image.bottom - image.top > 300, `${where}: the image is the tall side`);
    const gap = words.top - title.bottom;
    ok(gap >= 0 && gap <= 24, `${where}: ${gap}px between the Split feature's title and words`);
  }
});
