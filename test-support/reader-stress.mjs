import { deepEqual, equal, ok } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { PAGE } from '../feel/checks/page.mjs';
import { buildStressSuite, STRESS_CASES } from '../judge/lib/stress-cases.mjs';
import { START_IMAGE, startPage } from '../scripts/lib/start-page.mjs';
import { drawPublished } from './published-reader.mjs';
import { richLetterSection } from './rich-letter-page.mjs';

const holds = PAGE['stress-holds'];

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
  const canvas = document.querySelector('main [data-section]');
  const blocks = Array.from(document.querySelectorAll('[data-section] [data-block]'));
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
    root: parseFloat(view.getComputedStyle(root).fontSize),
    body: parseFloat(view.getComputedStyle(document.body).fontSize),
    boxes, viewport_w: innerWidth * scale, scroll_w: root.scrollWidth * scale, scale,
    grid: view.getComputedStyle(canvas).display, direction: view.getComputedStyle(canvas).direction,
    heading: heading.textContent, paragraph: canvas.querySelector('p').textContent,
    images: Array.from(document.images, (img) => {
      if (!img.complete) throw new Error('image still loading');
      return img.naturalWidth > 0;
    }),
  };
}

async function capture(page, origin, section, font, renderer) {
  const dir = JSON.stringify(section.dir ?? 'ltr');
  const scale = section.stress.textScale ?? 1;
  if (renderer !== '/live') {
    await drawPublished(page, renderer, [section], font, 320 / scale, scale);
    return page.evaluate(`(${measure})(window, ${dir})`);
  }
  const saved = await fetch(origin + '/api/draft', { method: 'PUT', body: JSON.stringify({ section }) });
  equal(saved.status, 200);
  const { rev } = await saved.json();
  const url = origin + '/live?rev=' + encodeURIComponent(rev);
  await page.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: font * 13 / 16 } });
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 320 / scale, height: 800 / scale, deviceScaleFactor: scale, mobile: false,
  });
  equal((await page.send('Page.navigate', { url })).errorText, undefined);
  const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(ready).catch(() => false)) {
      return await page.evaluate(`(${measure})(window, ${dir})`);
    }
    await pause(50);
  }
  throw new Error('STRESS-1: /live did not load');
}

// Exercise #907's exact mutations at both normal and doubled browser text, with zoom applied on top.
/** @param {import('node:test').TestContext} t
 * @param {Awaited<ReturnType<typeof import('./journey-tab.mjs').journeyTab>>} tab @param {16 | 32} font */
export async function stressReadings(t, tab, font, renderer = '/live') {
  const { origin } = new URL(tab.server.url);
  const sources = corpus();
  deepEqual(sources.map(({ id }) => id), ['s1', 'letter']);
  deepEqual(STRESS_CASES, ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image']);
  const readings = [], failures = [];
  for (const source of sources) {
    const ids = source.blocks.map(({ id }) => id);
    ok(ids.length > 0);
    if (renderer === 'site') {
      ids.unshift('site-name', 'site-about');
      ids.push('site-note');
    }
    const images = source.blocks.filter(({ type }) => type === 'image' || type === 'figure');
    ok(images.length > 0);
    const [heading, paragraph] = source.blocks;
    const cases = [];
    for (const section of buildStressSuite(source)) {
      const name = section.stress.mode;
      const label = [renderer, source.id, name].join(' ');
      const row = await capture(tab, origin, section, font, renderer);
      deepEqual([row.root, row.body], [font, font], label);
      deepEqual(row.boxes.map(({ id }) => id), ids, label);
      equal(row.grid, 'grid', label);
      equal(row.scale, name === 'zoom-200' ? 2 : 1, label);
      equal(row.direction, name === 'rtl' ? 'rtl' : 'ltr', label);
      // Standalone also loads a hidden sizing copy of each image.
      const drawn = renderer === 'standalone' ? images.length * 2 : images.length;
      deepEqual(row.images, Array(drawn).fill(name !== 'missing-image'), label);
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
    readings.push({ id: source.id, cases });
    failures.push(...defects.map((reason) => renderer + ' ' + source.id + ' ' + reason));
    t.diagnostic(`${source.id} ${font}px: ${cases.length} cases × ${ids.length} blocks, ${defects.length} defects`);
  }
  deepEqual(failures, []);
  return readings;
}
