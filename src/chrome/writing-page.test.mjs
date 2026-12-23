// Agility's own page as a sheet: one button at a time is filled, the line under the bar comes with the scrolling, the
// bar comes when the mouse is near its place, and what is away stands in More.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { layTheSheet, mountWritingPage } from './writing-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function page() {
  const dom = new JSDOM(`<header class="top">
    <ui-button id="check"><button data-slot="button" data-variant="solid">Check page</button></ui-button>
    <div data-slot="agility-publish"><span data-slot="button" data-disabled>Publish request</span></div></header>
    <ui-popover id="more"><ui-popover-content><ui-popover-title>Page</ui-popover-title></ui-popover-content>
    </ui-popover>
    <bp-agility><div data-slot="agility-bar"><div data-slot="segmented-control" value="wide"><b value="wide">Wide</b>
    <b value="compact">Compact</b></div><div data-slot="agility-view"><ui-button aria-label="View">
    <button data-slot="button">View</button></ui-button></div></div>
    <div data-slot="agility-canvas"></div></bp-agility>`);
  const win = dom.window, doc = win.document;
  const find = (/** @type {string} */ part) => /** @type {HTMLElement} */ (doc.querySelector(part));
  const bar = find('[data-slot=agility-bar]');
  bar.getBoundingClientRect = () =>
    /** @type {DOMRect} */ ({ top: 53 - win.scrollY, bottom: 102 - win.scrollY });
  layTheSheet(doc);
  mountWritingPage(doc, find('bp-agility'));
  const point = (/** @type {number} */ clientY, pointerType = 'mouse') => doc.dispatchEvent(
    Object.assign(new win.MouseEvent('pointermove', { clientY }), { pointerType }));
  return { win, doc, bar, point, canvas: find('[data-slot=agility-canvas]'), check: find('#check button'),
    publish: find('[data-slot=agility-publish] span') };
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

test('the bar comes near the mouse, and never for a finger', () => {
  const { bar, point } = page(), wanted = () => bar.hasAttribute('data-wanted');
  const at = (/** @type {number} */ y, /** @type {string} */ hand) => { point(y, hand); return wanted(); };
  assert.deepEqual([at(400), at(110), at(400), at(60, 'touch')], [false, true, false, false]);
});

test('while a text is open the page says so, and how it was opened', async () => {
  const { doc, canvas } = page(), root = doc.documentElement;
  const open = async (/** @type {boolean} */ byKey) => {
    canvas.toggleAttribute('data-keys', byKey);
    const box = canvas.appendChild(doc.createElement('div'));
    box.dataset.slot = 'agility-text';
    await soon();
    const said = [root.hasAttribute('data-writing'), box.dataset.by];
    canvas.setAttribute('data-keys', 'before');
    await soon();
    assert.equal(box.dataset.by, said[1], 'a letter typed in it changes nothing');
    box.remove();
    await soon();
    return [...said, root.hasAttribute('data-writing')];
  };
  assert.deepEqual([await open(false), await open(true)], [[true, 'press', false], [true, 'key', false]]);
});

test('More has the page layout and View, and they do what the bar does', async () => {
  const { doc, bar } = page(), more = doc.querySelector('#more');
  const pressed = /** @type {string[]} */ ([]);
  bar.addEventListener('click', ({ target }) => pressed.push(/** @type {Element} */ (target).textContent ?? ''));
  const layout = /** @type {any} */ (more.querySelector('[aria-label="Page layout"]'));
  assert.equal(layout.getAttribute('value'), 'wide');
  bar.querySelector('[data-slot=segmented-control]').setAttribute('value', 'compact');
  await soon();
  assert.equal(layout.getAttribute('value'), 'compact');
  layout.value = 'wide';
  layout.dispatchEvent(new doc.defaultView.CustomEvent('valuechange', { detail: { value: 'wide' } }));
  await soon();
  /** @type {HTMLElement} */ (more.querySelector('[aria-label=View] [data-slot=button]')).click();
  assert.deepEqual(pressed, ['Wide', 'View']);
  assert.ok(bar.hasAttribute('data-wanted'), 'and the bar is seen, with the menu under its button');
});

test('the look has no colour of its own, and every rule asks for this page', () => {
  const css = readFileSync(new URL('./writing-page.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|rgb|hsl/i);
  for (const [line] of css.matchAll(/^[^\s@}].*\{$/gm)) assert.match(line, /^:root\[data-sheet\]/);
});
