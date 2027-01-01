// Which letter a press lands on, measured on lines that are drawn by a rule (test-support/drawn-page.mjs): 10 px for
// each letter, 20 px for each line. How a real browser draws them is tried in Chrome (scripts/dev-one-click.test.mjs).
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { draw, LEFT } from '../../test-support/drawn-page.mjs';
import { letterAt, placeKept, wordLines } from './caret-at.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {any} t @param {string} html @param {number} [most] letters in a line */
function drawn(t, html, most = 10) {
  const { window } = new JSDOM(`<div id="canvas"><div data-block-id="a">${html}</div></div>`);
  t.after(() => window.close());
  const canvas = window.document.getElementById('canvas');
  draw(window, canvas, { most });
  const host = /** @type {HTMLElement} */ (canvas.querySelector('[data-block-id]').firstElementChild);
  /** At `x` letters from where words start, and `line` lines down. */
  return { host, at: (/** @type {number} */ x, line = 0) => letterAt(host, LEFT + x * 10, line * 20 + 10) };
}

test('the nearest edge of the letter under the mouse, and beside the words the nearest end', (t) => {
  const { at } = drawn(t, '<p>Harbour</p>');
  deepEqual([0.2, 0.7, 3.4, 3.6, 6.9].map((x) => at(x)), [0, 1, 3, 4, 7]);
  deepEqual([at(-15), at(40), at(2.1, -3), at(2.1, 6)], [0, 7, 2, 2], 'left, right, over and under them');
});

test('a line that breaks: its own letters, and right of it the caret stays on that line', (t) => {
  // "Warm water " and "from the " and "sea"
  const { at } = drawn(t, '<p>Warm water from the sea</p>');
  deepEqual([at(0, 1), at(4.8, 1), at(1.1, 2)], [11, 16, 21]);
  equal(at(60, 0), 10, 'before the space, not first on the next line');
  equal(at(60, 1), 19);
  equal(at(60, 2), 23, 'the last line has no such space');
});

test('two spaces, line breaks of the author’s own, and an empty line between them', (t) => {
  const spaces = drawn(t, '<p>a  b</p>');
  deepEqual([0.9, 1.9, 2.9].map((x) => spaces.at(x)), [1, 2, 3]);
  const poem = drawn(t, '<p>One\nTwo\n\nEnd</p>');
  deepEqual([poem.at(60, 0), poem.at(0, 1), poem.at(60, 1), poem.at(60, 3)], [3, 4, 7, 12]);
});

test('words from right to left', (t) => {
  // The first letter stands furthest right: ten letters fit, so it ends at 10.
  const { at } = drawn(t, '<p>שלום</p>');
  deepEqual([at(9.8), at(9.2), at(6.2), at(20), at(-9)], [0, 1, 4, 0, 4]);
});

test('a character of several code units is never split', (t) => {
  const { at } = drawn(t, '<p>a👩‍👧b</p>'), size = '👩‍👧'.length;
  for (let x = 0; x <= size + 2; x += 0.25) equal([0, 1, 1 + size, 2 + size].includes(at(x)), true, `at ${x}`);
});

test('formatted words have places too, and where one can’t be told: no words, a page that isn’t drawn', (t) => {
  equal(drawn(t, '<p></p>').at(1), undefined);
  const { at } = drawn(t, '<p>Some <em>more</em></p>');
  deepEqual([at(1), at(5), at(7)], [1, 5, 7]);
  equal(drawn(t, '<p>Some <code>more</code></p>').at(1), undefined);
  const { host } = drawn(t, '<p>Some</p>');
  delete host.ownerDocument.defaultView['Range'].prototype.getClientRects;
  equal(letterAt(host, 1, 1), undefined);
  deepEqual(wordLines(host), []);
});

test('a place in words that lose blanks as they are stored', () => {
  for (const [drawn, at, stored, multiline, want] of /** @type {[string, number, string, boolean, any][]} */ ([
    ['Draft', 2, 'Draft', false, 2], ['Draftword ', 2, 'Draftword', false, 2], [' wordDraft', 7, 'wordDraft', false, 6],
    ['a  bDraft', 6, 'a bDraft', false, 5], ['a  bDraft', 2, 'a bDraft', false, 2], ['Draft  ', 7, 'Draft', false, 5],
    ['  Draft', 1, 'Draft', false, 0], ['a  b ', 3, 'a  b', true, 3], [' kept ', 3, ' kept ', true, 3],
    ['Draft', 2, 'Other', false, undefined], ['Draft', undefined, 'Draft', false, undefined]])) {
    equal(placeKept(drawn, at, stored, multiline), want, JSON.stringify([drawn, at, stored]));
  }
});

test('the lines of the first words, also inside a list', (t) => {
  const { host } = drawn(t, '<ul>\n<li>First one here</li><li>Second</li></ul>');
  deepEqual(wordLines(host).map(({ left, top }) => [left, top]), [[LEFT, 0], [LEFT, 20]]);
});
