// The bar keeps its height for as long as a press lasts, and never longer.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { stillUnderPress } from './press-still.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {import('node:test').TestContext} t */
function page(t) {
  const { window } = new JSDOM(`<main><div data-slot="agility-bar" style="min-height: 48px"><a>Undo</a>
    <div data-slot="agility-said"><i>Retry save</i></div></div><p>Words</p></main>`);
  t.after(() => window.close());
  const doc = window.document, style = window.getComputedStyle;
  window.getComputedStyle = (/** @type {Element} */ node) => node.matches('[data-slot=agility-bar]')
    ? { height: '48px' } : style(node);
  const get = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (doc.querySelector(selector));
  stillUnderPress(get('main'));
  const send = (/** @type {string} */ type, /** @type {EventTarget} */ on = get('p'), pointerId = 1) =>
    on.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), { pointerId }));
  const held = () => [get('[data-slot=agility-bar]').style.height, get('[data-slot=agility-said]').style.pointerEvents]
    .join(' ').trim();
  return { window, doc, get, send, held };
}
const HELD = '48px none';

test('a press holds the bar until its click has come', async (t) => {
  const { send, held } = page(t);
  send('pointerdown');
  assert.equal(held(), HELD);
  send('pointerup');
  await sleep(50);
  assert.equal(held(), HELD, 'a finger’s click comes later');
  send('click');
  assert.equal(held(), HELD, 'the click still finds what was pressed');
  await sleep(50);
  assert.equal(held(), '');
});

test('after a drag, which gives no click, it is let go too', async (t) => {
  const { send, held } = page(t);
  send('pointerdown');
  send('pointerup');
  await sleep(500);
  assert.equal(held(), '');
});

test('a second press at once, and a second finger, hold on', async (t) => {
  const { send, held } = page(t);
  for (const type of ['pointerdown', 'pointerup', 'click', 'pointerdown']) send(type);
  await sleep(500);
  assert.equal(held(), HELD, 'the click of the first press lets nothing go under the second');
  send('pointerdown', undefined, 2);
  send('pointerup');
  await sleep(500);
  assert.equal(held(), HELD, 'one finger is still down');
  send('pointerup', undefined, 2);
  await sleep(500);
  assert.equal(held(), '');
});

for (const [name, type, on] of /** @type {[string, string, 'doc' | 'window'][]} */ ([
  ['another window', 'blur', 'window'], ['another tab', 'visibilitychange', 'doc'],
  ['the browser’s menu', 'contextmenu', 'doc']])) {
  test(`a release that nobody hears of, in ${name}, holds nothing`, (t) => {
    const at = page(t);
    at.send('pointerdown');
    at.send(type, at[on]);
    assert.equal(at.held(), '');
  });
}

test('a press on what is said goes to its button', (t) => {
  const { get, send, held } = page(t);
  send('pointerdown', get('i'));
  assert.equal(held(), '');
});
