// What waits for an open box looks at the page itself, so it never waits for an event that doesn't come: a field that is
// drawn away gives no word of it, and an editor that is taken down neither.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { whenClosed } from '../src/canvas/open-box.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** A page with an editor, a text that is open in it, and the panel beside it. Counts what is left behind.
 * @param {import('node:test').TestContext} t */
function page(t) {
  const { window } = new JSDOM(`<main><bp-agility><textarea data-slot="agility-text"></textarea></bp-agility>
    <aside data-slot="agility-block-inspector"><input name="heading"></aside></main>`);
  t.after(() => window.close());
  const doc = window.document, timers = new Set(), ears = new Set();
  const { setInterval: start, clearInterval: stop } = window;
  Object.assign(window, {
    setInterval(/** @type {any[]} */ ...args) { const id = start(...args); timers.add(id); return id; },
    clearInterval(/** @type {number} */ id) { timers.delete(id); stop(id); },
  });
  const [listen, forget] = [doc.addEventListener.bind(doc), doc.removeEventListener.bind(doc)];
  // The page's own selectors listen too, for other things.
  doc.addEventListener = (/** @type {any[]} */ ...args) => { if (/focus/.test(args[0])) ears.add(args[1]);
    listen(...args); };
  doc.removeEventListener = (/** @type {any[]} */ ...args) => { ears.delete(args[1]); forget(...args); };
  const get = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (doc.querySelector(selector));
  /** @type {string[]} */ const made = [];
  return { get, made, left: () => timers.size + ears.size, size: () => { made.push('size'); },
    title: () => { made.push('title'); } };
}

test('with nothing open it is made at once', (t) => {
  const { get, made, left, size } = page(t);
  get('textarea').remove();
  assert.equal(whenClosed(get('bp-agility'), size), true);
  assert.deepEqual(made, ['size']);
  assert.equal(left(), 0);
});

test('with a text open each change waits, and is made once', async (t) => {
  const { get, made, left, size, title } = page(t), editor = get('bp-agility');
  for (const change of [size, title, size]) assert.equal(whenClosed(editor, change), false);
  await sleep(250);
  assert.deepEqual(made, []);
  get('textarea').remove();
  await sleep(250);
  assert.deepEqual(made, ['size', 'title']);
  assert.equal(left(), 0, 'nothing is left behind');
});

test('a field that is drawn away while it has the focus holds nothing', async (t) => {
  const { get, made, left, size } = page(t);
  get('textarea').remove();
  get('input').focus();
  assert.equal(whenClosed(get('bp-agility'), size), false);
  // As a browser does it, no focusout comes.
  get('aside').addEventListener('focusout', (event) => event.stopImmediatePropagation(), true);
  get('aside').replaceChildren();
  await sleep(250);
  assert.deepEqual(made, ['size']);
  assert.equal(left(), 0);
});

for (const open of ['textarea', 'input']) {
  test(`an editor that is taken down with its ${open} open lets go, and makes nothing`, async (t) => {
    const { get, made, left, size } = page(t), editor = get('bp-agility');
    if (open === 'input') get('textarea').remove();
    get(open).focus();
    assert.equal(whenClosed(editor, size), false);
    editor.remove();
    if (open === 'input') get('input').blur();
    await sleep(250);
    assert.deepEqual(made, []);
    assert.equal(left(), 0, 'nothing listens and nothing looks');
  });
}
