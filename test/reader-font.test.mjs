// Literal HarfBuzz targets from the two route paragraphs. The production table does not supply expectations.
// Probe the emitted CSS, the parser's independent word counter and the old narrow-column regression. Real files
// and the extended Unicode sample run in scripts/type-font-proof.mjs. Only hosted CI measures painted lines.
import { deepEqual, doesNotMatch, equal, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { blockHtml } from '../src/canvas/page-render.js';
import { measuredStyle, measureWidth } from '../src/canvas/reader-type.js';
import { matrix, ordinary } from '../test-support/type-matrix.mjs';
import { resolve } from '../test-support/type-proof.mjs';
import { readable, reference } from '../test-support/type-wrap.mjs';

const styles = /** @type {const} */ (['regular', 'semibold', 'bold', 'italic', 'eyebrow']);
const fixtures = [
  ['DejaVu Sans', 2048, [1303, 1425, 1425, 1303, 1425], [52.5, 54.5, 54.5, 52.5, 65.5]],
  ['Liberation Sans / Arial / Helvetica', 2048, [1139, 1139, 1139, 1139, 1139], [52.5, 56.5, 56.5, 52.5, 74]],
  ['Liberation Serif', 2048, [1024, 1024, 1024, 1024, 1024], [53, 56.5, 56.5, 53, 82.5]],
  ['Noto Sans', 1000, [572, 572, 572, 551, 572], [54, 58, 58, 53, 68.5]],
  ['Noto Serif', 1000, [559, 559, 559, 559, 559], [56, 60, 60, 54.5, 75]],
  ['Verdana', 2048, [1302, 1456, 1456, 1302, 1456], [53, 53, 53, 53, 65]],
  ['SF Text', 2048, [1290, 1365, 1402, 1290, 1365], [49.5, 48.5, 48.5, 49.5, 61.5]],
  ['SF Display', 2048, [1242, 1309, 1343, 1285, 1309], [44, 44.5, 44.5, 44, 58]],
];

test('match the calibrated column in each style, without a second ceiling', () => {
  for (const [name, units, zeros, targets] of fixtures) {
    for (const [i, style] of styles.entries()) {
      const eye = style === 'eyebrow', role = eye ? 'eyebrow' : 'plain';
      const css = measuredStyle(ordinary, '', role, style);
      doesNotMatch(css, /(?:letter|word)-spacing/);
      const preferred = targets[i];
      equal(resolve(css, zeros[i] / Number(units), eye), preferred, name + ' ' + style);
    }
  }
});

test('the seven title paths use their own face and leave the words intact', () => {
  const { section } = matrix(ordinary);
  const found = [];
  for (const block of section.blocks) {
    const html = blockHtml(block, undefined, new Set());
    const { document } = new JSDOM(html).window;
    for (const el of document.querySelectorAll('h2, strong, summary')) {
      const style = el.getAttribute('style');
      equal(el.textContent, ordinary);
      doesNotMatch(style, /(?:letter|word)-spacing/);
      const heading = el.localName === 'h2';
      const preferred = resolve(style, (heading ? 1402 : 1365) / 2048, false);
      equal(preferred, 48.5);
      if (el.localName === 'strong') equal(resolve(style, 1402 / 2048, false), 48.5);
      equal(resolve(style, 1425 / 2048, false), 54.5);
      found.push(block.type + '/' + el.localName);
    }
  }
  deepEqual(found.sort(), ['callout/strong', 'card/strong', 'expandable/summary', 'form/strong', 'heading/h2',
    'steps/strong', 'tabs/summary']);
});

test('missing, duplicate or switched metric rules cannot be silently accepted', () => {
  const css = measuredStyle(ordinary, '', 'inline', 'semibold');
  for (const mutant of ['', css + css, css.replace('0.6958em', '0.5em'), css.replace('max-inline-size', 'width'),
    css + 'max-inline-size: 50.5ch;', css + 'letter-spacing: -0.01em;', css + 'word-spacing: 1px;',
    css.replace('sign(', 'abs(')]) {
    throws(() => resolve(mutant, 1425 / 2048, false));
  }
});

test('word reference excludes the last line and rejects both trivial cap mutants', () => {
  const fixed = { em: 1000, zero: 500, width: () => 500, kern: () => 0 };
  const measure = reference(fixed, 'ninechars '.repeat(24).trim(), false);
  deepEqual(measure(65), { lines: [59, 59, 59, 59], typical: 59, max: 59, cap: 32500,
    smallest: 40500, shortest60: 34500 });
  deepEqual(measure(70), { lines: [69, 69, 69, 29], typical: 69, max: 69, cap: 35000,
    smallest: 40500, shortest60: 34500 });
  equal(readable(measure(70)), true);
  for (const cap of [55, 65, 81, 95]) equal(readable(measure(cap)), false);
  throws(() => reference(fixed, '', false));
  throws(() => measure(0));
});

test('SF Display Italic rejects an 81st glyph in both pair phases, including interior runs', () => {
  // The last character sees a different follower in the grouped minima. Keep both directions.
  const limits = { ci: '45.5ch', ic: '45.5ch', le: '46.5ch', el: '46ch',
    gj: '48.5ch', jg: '48.5ch', ty: '50ch', yt: '49ch' };
  for (const [pair, expected] of Object.entries(limits)) {
    const text = pair.repeat(160);
    equal(measureWidth(text), expected, pair);
    equal(measureWidth('W'.repeat(100) + text + 'W'.repeat(100)), expected, pair);
  }
  const hair = measuredStyle('\u200a'.repeat(82));
  match(hair, /^inline-size: min\(100%, 1\.5ch\);/);
  doesNotMatch(hair, /spacing/);
});

test('a dense interior window vetoes widening, including when the old cap reached 51ch', () => {
  const dense = 'store '.repeat(41), wide = 'W'.repeat(81);
  equal(measureWidth(dense), '50.5ch');
  equal(measureWidth(wide + dense + wide), '50.5ch');
  for (const role of /** @type {const} */ (['plain', 'inline', 'padded'])) {
    equal(measureWidth(ordinary, role), 'var(--agility-column, 50ch)');
    equal(resolve(measuredStyle(ordinary, '', role, 'bold'), 1425 / 2048, false), 54.5);
  }
  equal(measureWidth(ordinary, 'cell'), 'calc(var(--agility-column, 50ch) + 2 * var(--live-cell-padding) + 2px)');
  equal(measureWidth('il'.repeat(81), 'cell'), 'calc(25ch + 2 * var(--live-cell-padding) + 2px)');
});

test('zero-advance spacing glyphs get a fallback only in dense text', () => {
  const joined = '👩‍💻'.repeat(81);
  doesNotMatch(measuredStyle(joined), /font-family:/);
  match(measuredStyle(joined + '˝'.repeat(100)), /^font-family: Noto Sans, Helvetica, sans-serif;/);
  for (const c of '˝‿⁀⁔꙾꜠꜡꭛') {
    match(measuredStyle(c.repeat(81)), /^font-family: Noto Sans, Helvetica, sans-serif;/);
    doesNotMatch(measuredStyle(ordinary + c), /font-family:/);
  }
});
