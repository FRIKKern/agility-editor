// Resolve the two renderers' emitted heading clamps against a literal neutral scale. The parent grows with
// the article body. Hosted browser tests own the actual container dimensions, cascade and wrapping.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LIVE_CSS } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveCss } from '../scripts/lib/live-page.mjs';
import { SITE_CSS } from '../src/canvas/page-css.js';
import { blockHtml } from '../src/canvas/page-render.js';
import { buildHeading } from '../src/canvas/prose.js';
import { NEUTRAL_TYPE } from '../src/canvas/reader-type.js';
import { createM1Page } from '../src/model/m1-page.js';
import { labels } from '../test-support/type-law.mjs';
import { replay } from '../test-support/type-metrics.mjs';
import { units } from '../test-support/type-units.mjs';

const { document } = new JSDOM('').window;
const levels = [1, 2, 3, 4];

function clamps(surface) {
  return levels.map(level => {
    const block = { id: 'title', type: 'heading', heading: 'Welcome', level };
    const css = surface === 'canvas' ? buildHeading(document, block, '').getAttribute('style')
      : blockHtml(block, undefined, new Set());
    const fit = /font-size: clamp\(([\d.]+)em, ([\d.]+)cqi, var\(--agility-type-h(\d)/.exec(css);
    ok(fit, css);
    equal(Number(fit[3]), level);
    return [Number(fit[1]), Number(fit[2])];
  });
}

function sizes(fit, root, width, room) {
  const bounded = (lo, value, hi) => Math.max(lo, Math.min(value, hi));
  const full = [
    bounded(2 * root, 1.75 * root + width / 100, 2.5 * root),
    bounded(1.5 * root, 1.375 * root + width / 160, 1.875 * root),
    bounded(1.25 * root, 1.125 * root + width / 200, 1.5 * root),
    1.125 * root,
  ];
  const body = bounded(root, 0.0125 * width + 0.4 * root, 1.25 * root);
  return [...fit.map(([min, rate], i) => bounded(min * body, room * rate / 100, full[i])), body];
}

test('the neutral heading ceilings used by the reference still match the skin', () => {
  deepEqual(NEUTRAL_TYPE, {
    body: 'clamp(1rem, 1.25 * var(--agility-vw, 1vw) + 0.4rem, 1.25rem)',
    h1: 'clamp(2rem, 1.75rem + var(--agility-vw, 1vw), 2.5rem)',
    h2: 'clamp(1.5rem, 1.375rem + 0.625 * var(--agility-vw, 1vw), 1.875rem)',
    h3: 'clamp(1.25rem, 1.125rem + 0.5 * var(--agility-vw, 1vw), 1.5rem)',
    h4: '1.125rem',
  });
});

for (const surface of ['canvas', '/live']) {
  test(surface + ' keeps each heading at least 1.1 times the next at 200% text', () => {
    const fit = clamps(surface);
    for (const width of [390, 320, 1440]) {
      const px = sizes(fit, 32, width, width - 80);
      ok(px.every((n, i) => !i || px[i - 1] * 10 >= n * 11), width + 'px: ' + px);
    }
    deepEqual(sizes(fit, 32, 390, 310), [52.7, 46.5, 40, 36, 32]);
    deepEqual(sizes(fit, 32, 320, 240), [48.64, 44.16, 40, 36, 32]);
    deepEqual(sizes(fit, 32, 1440, 1360), [70.4, 53, 43.2, 36, 32]);
    for (const root of [16, 32]) {
      for (let width = 320; width <= 1440; width++) {
        for (const room of [1, width - 80, width, width / 2]) {
          const px = sizes(fit, root, width, room);
          equal(width >= 48 * px.at(-1), width >= 48 * root, 'same 48em breakpoint at ' + width);
          ok(px.every((n, i) => !i || px[i - 1] * 10 >= n * 11), [root, width, room, px].join(' '));
        }
      }
    }
  });
}

// Full-width start-page heading. A canvas border replaces one pixel of gutter on each side.
// The published grid has no outer gutter and its two borders consume four pixels in total.
test('at 320px and 200% text the smallest stepped H1 fits Welcome in every reference bold face', () => {
  const canvas = readFileSync(new URL('../src/chrome/layout.css', import.meta.url), 'utf8');
  const published = renderLiveCss(createM1Page());
  const text = 'Welcome';
  const advances = replay(units, labels).filter(f => f.style === 'bold').map(({ font }) =>
    [...text].reduce((sum, c, i) => sum + font.width(c) + (i ? font.kern(text[i - 1], c) : 0), 0) / font.em);
  equal(advances.length, 10);
  equal(Math.max(...advances), 5.13134765625);
  for (const [name, css] of Object.entries({ canvas, live: LIVE_CSS, site: SITE_CSS, published })) {
    // The host and canvas each resolve the unit. A value inherited from the host would keep the editor's vw.
    const cap = name === 'canvas'
      ? /bp-agility, bp-agility \[data-slot\$=canvas\] \{\s*--u: min\(([\d.]+)\*var\(--agility-vw,1vw\)/.exec(css)
      : /--agility-unit: min\(([\d.]+)vw, var\(--ui-spacing, 0.25rem\)\);/.exec(css);
    ok(cap, name);
    const unit = Math.min(32 / 4, Number(cap[1]) * 320 / 100);
    const outer = name === 'published' ? 1 : name === 'site' ? Math.min(8, unit * 3) : unit * 3;
    const room = 320 - 2 * (outer + 2 * unit);
    const content = room - 2 * (3 * unit + (name === 'published' ? 1 : 0));
    const px = sizes(clamps(name), 32, 320, room);
    if (name === 'canvas' || name === 'live') {
      equal(content, 256);
      deepEqual(px, [48.64, 44.16, 40, 36, 32]);
      const unit375 = Math.min(8, Number(cap[1]) * 375 / 100);
      const [h1] = sizes(clamps(name), 32, 375, 375 - 10 * unit375);
      equal(h1, 55.78125);
      equal(375 - 16 * unit375, 300);
      ok(advances.every(em => em * h1 <= 300));
      const gutter = Number(cap[1]) * 390 / 100;
      deepEqual(sizes(clamps(name), 32, 390, 390 - 10 * gutter), [58.0125, 48, 40, 36, 32]);
    }
    ok(px.every((n, i) => !i || px[i - 1] * 10 >= n * 11), name);
    ok(advances.every(em => em * px[0] <= content), name + ' ' + content + 'px');
  }
});
