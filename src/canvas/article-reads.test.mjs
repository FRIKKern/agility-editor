// What the canvas works out for the space round columns and for a page's column limit it reads as own data, as the rest
// of it does (grid-reads.test.mjs): odd blocks and replaced built-ins never stop a drawing or move that space.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { renderCanvas } from './grid.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
/** @typedef {Parameters<typeof renderCanvas>} Args */
/** @type {(value: unknown) => Args[1]} */ const asSection = (value) => /** @type {Args[1]} */ (value);
/** @type {(value: unknown) => Args[3]} */ const asState = (value) => /** @type {Args[3]} */ (value);

/** A fresh canvas in its own window. @param {import('node:test').TestContext} t */
function canvasFor(t) {
  const { window } = new JSDOM('<div data-slot="agility-canvas"></div>');
  t.after(() => window.close());
  return /** @type {HTMLElement} */ (window.document.querySelector('div'));
}
/** The first page, a text beside a picture. @param {boolean} article @returns {any} */
function page(article) {
  const section = /** @type {any} */ (structuredClone(createM1Page()));
  if (article) section.layout.article = true;
  return section;
}
/** @param {HTMLElement} canvas */
const drawn = (canvas) => Array.from(canvas.querySelectorAll('[data-slot=agility-block]'),
  (node) => `${node.getAttribute('data-block-id')}:${node.getAttribute('aria-selected')}`).join(' ');

for (const article of [false, true]) {
  test(`unreadable blocks draw an empty page, and one the rest${article ? ', in an article' : ''}`, (t) => {
    const canvas = canvasFor(t), state = asState({ selected: [], lifted: null, fitContent: true });
    const boom = new Proxy({}, { ownKeys() { throw new Error('trap'); },
      getOwnPropertyDescriptor() { throw new Error('trap'); }, get() { throw new Error('trap'); } });
    const { proxy: revoked, revoke } = Proxy.revocable([], {});
    revoke();
    for (const frame of ['wide', 'compact']) {
      for (const blocks of [undefined, null, {}, 'words', 7, boom, revoked]) {
        const section = { ...page(article), blocks };
        assert.equal(renderCanvas(canvas, asSection(section), frame, state), true);
        assert.equal(drawn(canvas), '');
      }
      for (const bad of [boom, null, undefined, 7, {}, { id: {} }, { type: 'figure' }]) {
        const section = page(article), wide = section.layout.frames.wide.places;
        Object.assign(wide, { undefined: { area: [1, 5, 2, 13] }, null: { area: [1, 5, 2, 13] },
          b2: { area: [1, 13, 2, 21] } });
        section.blocks = [bad, { type: 'paragraph', id: 'b2', text: 'Two' }];
        assert.equal(renderCanvas(canvas, asSection(section), frame, state), true);
        assert.match(drawn(canvas), /b2:false$/);
      }
    }
  });
}

test('a built-in replaced after load moves no space round a row of columns', (t) => {
  const canvas = canvasFor(t), section = page(true);
  const air = () => ['wide', 'compact'].map((frame) => {
    renderCanvas(canvas, section, frame, asState({ selected: [], lifted: null, fitContent: true }));
    return Array.from(canvas.children, (node) => /** @type {HTMLElement} */ (node).style.marginBlockStart);
  });
  const before = air(), kept = { has: Set.prototype.has, get: Map.prototype.get, includes: Array.prototype.includes };
  const { places } = section.layout.frames.wide;
  const ours = (/** @type {unknown} */ value) => typeof value === 'string' && value in places;
  assert.deepEqual(before[0].map(Boolean), [false, true, true, true]);
  /** @type {string[][]} */ let after;
  try {
    Set.prototype.has = function has(value) { return ours(value) || kept.has.call(this, value); };
    Map.prototype.get = function get(key) { return ours(key) ? undefined : kept.get.call(this, key); };
    Array.prototype.includes = function includes(value) { return ours(value) || kept.includes.call(this, value); };
    after = air();
  } finally {
    Set.prototype.has = kept.has;
    Map.prototype.get = kept.get;
    Array.prototype.includes = kept.includes;
  }
  assert.deepEqual(after, before);
});
