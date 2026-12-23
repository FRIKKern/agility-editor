// Agility's own page as a sheet: one button at a time is filled, the line under the bar comes with the scrolling, and
// with one row at the top the bar comes when the mouse is near its place.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { layTheSheet, mountWritingPage } from './writing-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {string} [address] */
function page(address = 'http://localhost/') {
  const dom = new JSDOM(`<header class="top">
    <ui-button id="check"><button data-slot="button" data-variant="solid">Check page</button></ui-button>
    <div data-slot="agility-publish"><span data-slot="button" data-disabled>Publish request</span></div></header>
    <bp-agility><div data-slot="agility-bar"></div></bp-agility>`, { url: address });
  const win = dom.window, doc = win.document;
  const find = (/** @type {string} */ part) => /** @type {HTMLElement} */ (doc.querySelector(part));
  const bar = find('[data-slot=agility-bar]');
  bar.getBoundingClientRect = () =>
    /** @type {DOMRect} */ ({ top: 53 - win.scrollY, bottom: 102 - win.scrollY });
  layTheSheet(doc);
  mountWritingPage(doc, find('bp-agility'));
  const point = (/** @type {number} */ clientY, pointerType = 'mouse') => doc.dispatchEvent(
    Object.assign(new win.MouseEvent('pointermove', { clientY }), { pointerType }));
  return { win, doc, bar, point, check: find('#check button'), publish: find('[data-slot=agility-publish] span') };
}
const weights = ({ check, publish }) => [check.dataset.variant, publish.dataset.variant];

test('Check page is filled until this version has passed, then Publish request alone', async () => {
  const at = page();
  assert.deepEqual(weights(at), ['solid', 'ghost']);
  at.publish.removeAttribute('data-disabled');
  await soon();
  assert.deepEqual(weights(at), ['ghost', 'solid']);
  at.publish.setAttribute('data-disabled', '');
  await soon();
  assert.deepEqual(weights(at), ['solid', 'ghost'], 'an edit makes it unchecked again');
});

test('the bar has a line only while the page runs under it', () => {
  const { win, bar } = page();
  const scroll = (/** @type {number} */ to) => {
    Object.defineProperty(win, 'scrollY', { value: to, configurable: true });
    win.dispatchEvent(new win.Event('scroll'));
    return bar.hasAttribute('data-under');
  };
  assert.deepEqual([0, 30, 53, 400, 0].map(scroll), [false, false, true, true, false]);
});

test('with one row at the top the bar comes near the mouse, never for a finger, and two rows need nothing', () => {
  const one = page('http://localhost/?top=one'), wanted = () => one.bar.hasAttribute('data-wanted');
  assert.equal(one.doc.documentElement.dataset.top, 'one');
  one.point(400);
  assert.equal(wanted(), false);
  one.point(110);
  assert.equal(wanted(), true);
  one.point(400);
  assert.equal(wanted(), false);
  one.point(60, 'touch');
  assert.equal(wanted(), false);
  const two = page();
  two.point(60);
  assert.equal(two.doc.documentElement.dataset.top, undefined);
  assert.equal(two.bar.hasAttribute('data-wanted'), false);
});

test('the look has no colour of its own, and every rule asks for this page', () => {
  const css = readFileSync(new URL('./writing-page.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|rgb|hsl/i);
  for (const [line] of css.matchAll(/^[^\s@}].*\{$/gm)) assert.match(line, /^:root\[data-sheet\]/);
});
