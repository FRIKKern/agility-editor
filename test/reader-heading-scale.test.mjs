// Resolve the two renderers' emitted heading clamps against a literal neutral scale. The parent and root
// are the same size here. Hosted browser tests own the actual container dimensions, cascade and wrapping.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { blockHtml } from '../src/canvas/page-render.js';
import { buildHeading } from '../src/canvas/prose.js';
import { NEUTRAL_TYPE } from '../src/canvas/reader-type.js';

const { document } = new JSDOM('').window;
const levels = [1, 2, 3, 4];

function clamps(surface) {
  return levels.map(level => {
    const block = { id: 'title', type: 'heading', heading: 'Welcome', level };
    const css = surface === 'canvas' ? buildHeading(document, block, '').getAttribute('style')
      : blockHtml(block, undefined, new Set());
    const fit = /font-size: clamp\(([\d.]+)r?em, ([\d.]+)cqi, var\(--agility-type-h(\d)/.exec(css);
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
  return [...fit.map(([min, rate], i) => bounded(min * root, room * rate / 100, full[i])), root];
}

test('the neutral heading ceilings used by the reference still match the skin', () => {
  deepEqual(NEUTRAL_TYPE, {
    body: '1rem',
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
    deepEqual(sizes(fit, 32, 320, 240), [49.6, 44.8, 40, 36, 32]);
    deepEqual(sizes(fit, 32, 1440, 1360), [70.4, 53, 43.2, 36, 32]);
    for (const root of [16, 32]) {
      for (let width = 320; width <= 1440; width++) {
        for (const room of [1, width - 80, width, width / 2]) {
          const px = sizes(fit, root, width, room);
          ok(px.every((n, i) => !i || px[i - 1] * 10 >= n * 11), [root, width, room, px].join(' '));
        }
      }
    }
  });
}
