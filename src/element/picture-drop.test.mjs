// Where a dropped picture goes when the drop itself ends a text: under the words just written, where the line showed.
// And one that can't be opened leaves nothing behind.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { stopSaid } from '../chrome/said-place.js';
import { PIXEL, url } from '../../test-support/picture-panel.mjs';
import { mount } from './embed-harness.mjs';
import { mountPictureDrop } from './picture-drop.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** The heading with a text open in it, which puts a paragraph in below as it ends, or puts nothing in.
 * @param {import('node:test').TestContext} t @param {boolean} writes @param {string} [open] whose text is open
 * @param {Buffer | string} [bytes] of the file */
async function drop(t, writes, open = 'h1', bytes = PIXEL) {
  const { el } = mount({ frame: 'wide' }), { window } = new JSDOM(`<bp-agility><div data-slot="agility-bar"></div>
    <div data-slot="agility-canvas">${el.section.blocks.map((/** @type {any} */ { id }) =>
    `<div data-slot="agility-block" data-block-id="${id}"></div>`).join('')}</div></bp-agility>`);
  const doc = window.document, editor = /** @type {any} */ (doc.querySelector('bp-agility'));
  for (const name of ['section', 'rev', 'readOnly', 'selected', 'frame', 'fields', 'values']) {
    Object.defineProperty(editor, name, { get: () => el[name] });
  }
  Object.assign(editor, { apply: el.apply.bind(el),
    focusBlock: (/** @type {string} */ id) => { el.select([id]); return true; } });
  Object.assign(window, { focus() {}, CSS: { escape: String }, Image: class extends window.EventTarget {
    naturalWidth = 1; naturalHeight = 1;
    async decode() {}
  } });
  t.after(() => { stopSaid(editor); window.close(); });
  mountPictureDrop(doc, editor);
  const block = (/** @type {string} */ id) => /** @type {Element} */ (doc.querySelector(`[data-block-id=${id}]`));
  const text = doc.createElement('div');
  text.tabIndex = 0;
  text.dataset.slot = 'agility-text';
  block(open).append(text);
  text.focus();
  text.addEventListener('blur', () => {
    text.remove();
    if (writes) el.apply({ op: 'insert-after', afterId: open, block: { id: 'new', type: 'paragraph', text: 'New.' } });
  });
  const file = new window.File([bytes], 'a.png', { type: 'image/png' });
  const event = Object.assign(new window.Event('drop', { bubbles: true, cancelable: true }), { clientX: 5, clientY: 5,
    dataTransfer: { types: ['Files'], items: [{ kind: 'file' }], files: [file] } });
  block('h1').dispatchEvent(event);
  equal(event.defaultPrevented, true);
  const tries = bytes === PIXEL ? 100 : 15;
  for (let n = 0; n < tries && !el.section.blocks.some((/** @type {any} */ { src }) => src === url(PIXEL)); n++) {
    await sleep(20);
  }
  return el.section.blocks.slice(0, 3).map((/** @type {any} */ { id, src }) => src === url(PIXEL) ? 'picture' : id);
}

test('below a heading whose text puts a paragraph in as it ends, the picture lies under that paragraph', async (t) => {
  deepEqual(await drop(t, true), ['h1', 'new', 'picture']);
});

test('a text that puts nothing in, or that is open in another block, changes nothing of where it goes', async (t) => {
  deepEqual(await drop(t, false), ['h1', 'picture', 'p1']);
  deepEqual(await drop(t, true, 'p1'), ['h1', 'picture', 'p1']);
});

test('a file that is no picture leaves the page as it was, with no empty block', async (t) => {
  deepEqual(await drop(t, false, 'h1', 'not a picture'), ['h1', 'p1', 'img']);
});
