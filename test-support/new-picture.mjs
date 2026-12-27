// Pictures dropped and pasted on Agility's own page, without a browser. A picture opens at once, or when the test says
// so (`slow`), and a file that takes another picture's place is only noted (`given`): it goes the way of Choose image…,
// and that far only when the test says so (`replaces`).
import { ok } from 'node:assert/strict';
import { shortOf } from '../src/chrome/said-fit.js';
import { mountPictureDrop } from '../src/element/picture-drop.js';
import { quiet, view } from './held-saves.mjs';
import { PIXEL } from './picture-panel.mjs';

const doc = view.document, FILE = '[data-slot=agility-block-inspector] input[type=file]';
export const file = (name = 'shot.png', bytes = PIXEL) => new view.File([bytes], name, { type: 'image/png' });
const later = (/** @type {number} */ ms) => new Promise((done) => { setTimeout(done, ms); });

/** @param {import('node:test').TestContext} t @param {any} me the page, from held-saves.mjs */
export function pictures(t, me) {
  const { editor } = me, input = view.HTMLInputElement.prototype;
  const files = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(input, 'files'));
  const { Image } = view, bitmap = /** @type {any} */ (view).createImageBitmap;
  const draws = view.HTMLCanvasElement.prototype, { getContext } = draws;
  /** @type {string[]} */ const given = [];
  /** @type {(() => void)[]} */ const waiting = [];
  let slow = false, replaces = false;
  /** What the file field holds. @type {File[]} */ let chosen = [];
  Object.assign(view, { focus() {}, CSS: globalThis.CSS, DataTransfer: class {
    /** @type {File[]} */ files = [];
    items = { add: (/** @type {File} */ one) => { this.files.push(one); } };
  }, Image: class extends view.EventTarget {
    naturalWidth = 30; naturalHeight = 40;
    decode() { return slow ? new Promise((open) => waiting.push(() => open(undefined))) : Promise.resolve(); }
  }, createImageBitmap: async () => ({ width: 9, height: 9, close() {} }) });
  draws.getContext = /** @type {any} */ (() => null); // a page with no room for it as it is has none for a smaller one
  Object.defineProperty(input, 'files',
    { configurable: true, get: () => chosen, set(some) {
      given.push(editor.selected[0]);
      if (replaces) chosen = some;
    } });
  const stop = (/** @type {Event} */ event) => {
    if (!replaces && /** @type {Element} */ (event.target).matches(FILE)) event.stopImmediatePropagation();
  };
  view.addEventListener('change', stop, true);
  // Every page here has the same window, which the one before must no longer listen to.
  /** @type {[any, any[]][]} */ const heard = [];
  const adds = [doc, view].map((/** @type {any} */ on) => {
    const add = on.addEventListener;
    on.addEventListener = (/** @type {any[]} */ ...how) => { heard.push([on, how]); add.apply(on, how); };
    return () => { on.addEventListener = add; };
  });
  mountPictureDrop(doc, editor);
  for (const back of adds) back();
  t.after(() => {
    for (const [on, how] of heard) on.removeEventListener(...how);
    for (const name of ['DataTransfer', 'CSS']) Reflect.deleteProperty(view, name);
    Object.assign(view, { Image, createImageBitmap: bitmap });
    draws.getContext = getContext;
    Object.defineProperty(input, 'files', files);
    view.removeEventListener('change', stop, true);
  });
  const block = (/** @type {string} */ id) =>
    editor.section.blocks.find((/** @type {any} */ each) => each.id === id);
  /** @param {Event} event @param {number} [ms] */
  const send = async (event, ms = 700, at = /** @type {Element} */ (doc.activeElement ?? doc.body)) => {
    at.dispatchEvent(event);
    await later(event.defaultPrevented ? ms : 20);
    await quiet();
    return event.defaultPrevented;
  };
  const note = () => doc.querySelector('[data-slot=agility-key-note]')?.textContent ?? '';
  return { ...me, given, block, later, note,
    ids: () => editor.section.blocks.map((/** @type {any} */ { id }) => id),
    /** Whether the block is a picture with the file in it. @param {string} id */
    holds: (id) => block(id)?.type === 'figure' && block(id).src.startsWith('data:image/png;base64,'),
    said: (/** @type {string} */ words) =>
      ok([words, shortOf(words)].includes(note()), `“${note()}” is not “${words}”`),
    /** All that the bar says. */
    bar: () => doc.querySelector('[data-slot=agility-said-line]')?.textContent ?? '',
    /** From now on a picture dropped on another one takes its place. */
    replaces() { replaces = true; },
    /** From now on a picture opens when the test calls the answer. */
    slow() {
      slow = true;
      return async () => {
        for (let n = 0; n < 60 && !waiting.length; n++) await later(5);
        ok(waiting.length, 'a picture is being opened');
        waiting.shift()?.();
        await later(30);
      };
    },
    /** Whether it was taken. @param {File[]} [some] @param {string} [words] copied with it @param {string} [html] */
    paste(some = [file()], words, html) {
      const types = words === undefined ? [] : ['text/plain'];
      if (html) types.push('text/html');
      if (some.length) types.push('Files');
      const getData = (/** @type {string} */ type) => (type === 'text/html' ? html : words) ?? '';
      return send(Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { files: some, types, getData } }));
    },
    /** Drops a file on a block or element. @param {string | Element} id @param {File} [one] @param {number} [ms] */
    drop(id, one = file(), ms = 700) {
      const event = Object.assign(new view.Event('drop', { bubbles: true, cancelable: true }),
        { dataTransfer: { types: ['Files'], items: [{ kind: 'file' }], files: [one] }, clientY: 0 });
      const at = typeof id === 'string'
        ? editor.querySelector(`[data-slot=agility-canvas] [data-block-id="${id}"]`) : id;
      return send(event, ms, at);
    } };
}
