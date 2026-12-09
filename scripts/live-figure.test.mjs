import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildFigure, figureHtml } from '../src/canvas/figure.js';
import { displayBlock } from '../src/model/bound-display.js';
import { escapeHtml, safePageUrl } from './lib/barkui-serve.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;
const MARK = 'data-block="img"';
const ALT = 'A triangle centered on a plain background.', CAPTION = 'A study in simple shapes.';
const figure = { id: 'img', type: 'figure', label: 'Figure', src: '/favicon.svg', alt: ALT, caption: CAPTION };

/** The figure as the live page writes it, and as the canvas draws it, from the same shown block. */
function both(/** @type {any} */ block) {
  const shown = displayBlock(block), label = 'Figure';
  const live = figureHtml(shown, { src: safePageUrl(shown.src, true), mark: MARK, escape: escapeHtml, label });
  return { live, canvas: buildFigure(document, shown, { area: [1, 1, 2, 2], focal: [0.5, 0.4] }, label).outerHTML };
}

/** The live markup with its block mark and the canvas with its focal point left out: what both must draw alike. */
const drawn = (/** @type {string} */ html) => html.replace(` ${MARK}`, '').replace(/ style="[^"]*"/, '');

test('an unbound figure, and a bound one with a value, write the same live markup as before', () => {
  // Pinned from the live page before the empty frame existed: these figures must not change by a byte.
  equal(both(figure).live, `<figure><img ${MARK} src="/favicon.svg" alt="${ALT}"><figcaption>${CAPTION}</figcaption>`
    + '</figure>');
  equal(both({ ...figure, src: undefined }).live, `<figure ${MARK}><figcaption>${CAPTION}</figcaption></figure>`);
  equal(both({ ...figure, src: undefined, caption: undefined }).live,
    `<figure ${MARK}><figcaption>Figure</figcaption></figure>`);
  equal(both({ ...figure, binding: { field: 'hero', fallback: '/favicon.svg' } }).live, both(figure).live);
});

test('a bound figure with no value writes an empty frame named by its placeholder, then its own caption', () => {
  const words = '[hero: no value yet]';
  equal(both({ ...figure, binding: { field: 'hero' } }).live, `<figure ${MARK}><div role="img" aria-label="${words}">`
    + `${words}</div><figcaption>${CAPTION}</figcaption></figure>`);
});

test('the canvas and the live page draw every figure alike', () => {
  for (const block of [figure, { ...figure, src: undefined }, { ...figure, src: undefined, caption: undefined },
    { ...figure, binding: { field: 'hero' } }, { ...figure, caption: undefined, binding: { field: 'hero' } },
    { ...figure, alt: 'Fish & chips', binding: { field: 'hero', fallback: '/favicon.svg' } }]) {
    const { live, canvas } = both(block);
    equal(drawn(canvas), drawn(live));
  }
});
