// STRESS-1 at 320 window pixels. Prediction: all five cases hold on both /live pages.
// The law's recorded corpus and its 12px clipping plant run alongside fresh Chrome measurements.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { PAGE } from '../feel/checks/page.mjs';
import { openPage } from '../judge/browser/cdp.mjs';
import { buildStressSuite, STRESS_CASES } from '../judge/lib/stress-cases.mjs';
import { richLetterSection } from '../test-support/rich-letter-page.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, freePort, startTestChrome } from './lib/chrome.mjs';
import { START_IMAGE, startPage } from './lib/start-page.mjs';

const holds = PAGE['stress-holds'];
const read = (path) => JSON.parse(readFileSync(new URL('../feel/' + path, import.meta.url), 'utf8'));

test('STRESS-1 holds on every recording and rejects missing evidence and the clipped heading', () => {
  const law = read('laws.json').find(({ id }) => id === 'STRESS-1');
  equal(law.check, 'stress-holds');
  equal(law.threshold, 0);
  const dir = 'corpus/STRESS-1/';
  const files = readdirSync(new URL('../feel/' + dir, import.meta.url)).filter((f) => f.endsWith('.json'));
  ok(files.length, 'no STRESS-1 recordings');
  for (const file of files) deepEqual(holds(read(dir + file)), [], file);
  throws(() => holds({ cases: [] }), /no cases/);
  deepEqual(holds(read('plants/STRESS-1.json')), ['case heading-3x: h1 is clipped']);
});

// The starter has a pinned compact grid. The longer letter derives compact from wide.
// Serve the same real PNG locally for both pictures and give the unfinished link a destination.
function corpus() {
  const letter = richLetterSection();
  for (const block of letter.blocks) {
    if (block.type === 'image') block.src = START_IMAGE;
    if (block.id === 'soon') block.href = '#';
  }
  return [startPage(), letter];
}

// Serialized for DevTools. Like the M1 zoom proof, convert CSS lengths back to window pixels.
/** @param {Window & typeof globalThis} view */
async function measure(view, dir) {
  const { document, devicePixelRatio: scale, innerWidth } = view;
  const root = document.documentElement;
  root.dir = dir;
  await document.fonts.ready;
  const canvas = document.querySelector('[data-live] [data-slot=agility-canvas]');
  const blocks = Array.from(canvas.querySelectorAll('[data-block]'));
  const boxes = blocks.map((block) => {
    const id = block.getAttribute('data-block');
    // The image owns its caption. Include both in the overlap check, and check the children for clipping too.
    const box = block.closest('figure') ?? block;
    const { x, y, width, height } = box.getBoundingClientRect();
    if (!block.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || !width || !height) {
      throw new Error(id + ' is not visible');
    }
    const parts = [box, ...box.querySelectorAll('*'), box.parentElement];
    const overflow = (axis) => Math.max(0, ...parts.map((el) => el['scroll' + axis] - el['client' + axis]));
    return {
      id, x: x * scale, y: y * scale, w: width * scale, h: height * scale,
      content_w: (width + overflow('Width')) * scale, content_h: (height + overflow('Height')) * scale,
    };
  });
  const heading = canvas.querySelector('h1');
  return {
    boxes, viewport_w: innerWidth * scale, scroll_w: root.scrollWidth * scale, scale,
    grid: view.getComputedStyle(canvas).display, direction: view.getComputedStyle(canvas).direction,
    heading: heading.textContent, paragraph: canvas.querySelector('p').textContent,
    images: Array.from(document.images, (img) => {
      if (!img.complete) throw new Error('image still loading');
      return img.naturalWidth > 0;
    }),
  };
}

async function capture(port, origin, section) {
  const saved = await fetch(origin + '/api/draft', { method: 'PUT', body: JSON.stringify({ section }) });
  equal(saved.status, 200);
  const { rev } = await saved.json();
  const url = origin + '/live?rev=' + encodeURIComponent(rev);
  const page = await openPage(port);
  try {
    const scale = section.stress.textScale ?? 1;
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 320 / scale, height: 800 / scale, deviceScaleFactor: scale, mobile: false,
    });
    equal((await page.send('Page.navigate', { url })).errorText, undefined);
    const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
    for (let i = 0; i < 400; i++) {
      if (await page.evaluate(ready).catch(() => false)) {
        const dir = JSON.stringify(section.dir ?? 'ltr');
        return await page.evaluate(`(${measure})(window, ${dir})`);
      }
      await pause(50);
    }
    throw new Error('STRESS-1: /live did not load');
  } finally {
    await page.close();
  }
}

test('STRESS-1 on /live at 320px with pinned and derived compact rows', { timeout: 240000 }, async (t) => {
  ok(findChrome(), 'STRESS-1 requires Chrome');
  const port = await freePort();
  const server = await startDevServer(0);
  t.after(() => server.close());
  ok(await startTestChrome(t, port), 'Chrome started');
  const { origin } = new URL(server.url);
  const sources = corpus();
  deepEqual(sources.map(({ id }) => id), ['s1', 'letter']);
  deepEqual(STRESS_CASES, ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image']);
  const failures = [];
  for (const source of sources) {
    const ids = source.blocks.map(({ id }) => id);
    ok(ids.length > 0);
    const images = source.blocks.filter(({ type }) => type === 'image' || type === 'figure');
    ok(images.length > 0);
    const [heading, paragraph] = source.blocks;
    const cases = [];
    for (const section of buildStressSuite(source)) {
      const name = section.stress.mode;
      const label = source.id + ' ' + name;
      const row = await capture(port, origin, section);
      deepEqual(row.boxes.map(({ id }) => id), ids, label);
      equal(row.grid, 'grid', label);
      equal(row.scale, name === 'zoom-200' ? 2 : 1, label);
      equal(row.direction, name === 'rtl' ? 'rtl' : 'ltr', label);
      deepEqual(row.images, images.map(() => name !== 'missing-image'), label);
      equal(row.heading, section.blocks[0].heading, label);
      equal(row.paragraph, section.blocks[1].text, label);
      if (name === 'heading-3x') equal(row.heading, Array(3).fill(heading.heading).join(' '), label);
      if (name === 'text+40%') ok(row.paragraph.length >= String(paragraph.text).length * 1.4, label);
      if (name === 'rtl') ok(/\p{Script=Arabic}/u.test(row.paragraph), label);
      for (const { id, w, h, content_w, content_h } of row.boxes) {
        if (content_w > w || content_h > h) {
          t.diagnostic(`${label} ${id}: ${content_w}×${content_h} in ${w}×${h} window px`);
        }
      }
      cases.push({ name, ...row });
    }
    deepEqual(cases.map(({ name }) => name), STRESS_CASES);
    const defects = holds({ cases });
    failures.push(...defects.map((defect) => source.id + ': ' + defect));
    t.diagnostic(`${source.id}: ${cases.length} cases × ${ids.length} blocks, ${defects.length} defects`);
  }
  deepEqual(failures, []);
});
