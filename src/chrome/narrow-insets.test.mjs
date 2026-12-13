// The side insets of the header, .details, each .panel and the inspector sheet, as index.html sets them, worked out
// for a window width and a text size. At 200 % text in a 320 or 390 px window they stop at 5vw, so the Proof result
// gets at least 85 % of its panel's width (it got 74 % at 320 when each was 1rem). At 100 % text, or 768 px and
// wider, each is still 1rem. History's margin follows .details' inset.
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const history = readFileSync(new URL('./standalone-history.js', import.meta.url), 'utf8');

/** The rule's padding, by its selector at the start of a line. */
function padding(/** @type {string} */ selector) {
  const rule = new RegExp(`^ *${selector.replace(/[.]/g, '\\.')} \\{[^}]*?padding: ([^;]+);`, 'm').exec(html);
  ok(rule, `${selector} has a padding`);
  return rule[1];
}

/** The inline (side) part of a padding or margin shorthand. */
const side = (/** @type {string} */ value) => value.match(/(?:min|max)\([^)]*\)|\S+/g)?.[1] ?? value;

/** A length in px: rem, px, vw, and min() or max() of those. */
function px(/** @type {string} */ value, /** @type {number} */ width, /** @type {number} */ rem) {
  const call = /^(min|max)\((.*)\)$/.exec(value.trim());
  if (call) return Math[call[1]](...call[2].split(',').map((part) => px(part, width, rem)));
  const [, n, unit] = /^([\d.]+)(rem|px|vw)$/.exec(value.trim()) ?? [];
  ok(unit, `a length: ${value}`);
  return Number(n) * { rem, px: 1, vw: width / 100 }[unit];
}

const SELECTORS = ['.top, .details', '.panel', '.inspector'];

test('at 100 % text, or 768 px and wider, every side inset is 1rem', () => {
  for (const selector of SELECTORS) {
    for (const [width, rem] of [[320, 16], [390, 16], [768, 16], [1440, 16], [768, 32], [1440, 32]]) {
      equal(px(side(padding(selector)), width, rem), rem, `${selector} at ${width} px, ${rem} px text`);
    }
  }
});

test('at 200 % text in a phone window, the Proof words get at least 85 % of the panel', () => {
  for (const width of [320, 390]) {
    const [details, panel] = ['.top, .details', '.panel'].map((selector) => px(side(padding(selector)), width, 32));
    const box = width - 2 * details, words = box - 2 * panel - 2;
    ok(words / box >= 0.85, `${width}: ${words} of ${box} px`);
    ok(px(side(padding('.inspector')), width, 32) <= 0.075 * width, `${width}: the inspector sheet's inset`);
  }
});

test('History sits with the inset .details has', () => {
  const margin = /panel\.style\.margin = '([^']+)'/.exec(history)?.[1];
  equal(margin, padding('.top, .details'));
});
