// A page in jsdom over the real editor, for tests of a picture dropped where there is none (picture-new.js).
// A file is read when the test says so, and a host answers when the test says so.
import { createRequire } from 'node:module';
import { stopSaid } from '../src/chrome/said-place.js';
import { mount } from '../src/element/embed-harness.mjs';
import { newPictures } from '../src/element/picture-new.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
export const SRC = 'data:image/png;base64,AAAA';

/** @param {import('node:test').TestContext} t @param {any} [section] @param {object} [attrs]
 * @param {number} [fast] how many times faster its clock goes */
export function open(t, section = undefined, attrs = {}, fast = 1) {
  const { window } = new JSDOM(`<bp-agility><div data-slot="agility-bar"></div>
    <div data-slot="agility-canvas"></div></bp-agility><p id="reset-status"></p>`);
  const { el } = mount({ frame: 'wide', ...attrs }, section), doc = window.document;
  const { setTimeout: later, setInterval: often } = window;
  window.setTimeout = /** @type {any} */ ((/** @type {any} */ run, ms = 0) => later(run, ms / fast));
  window.setInterval = /** @type {any} */ ((/** @type {any} */ run, ms = 0) => often(run, ms / fast));
  const editor = /** @type {any} */ (doc.querySelector('bp-agility'));
  for (const name of ['section', 'rev', 'readOnly', 'selected', 'frame', 'fields', 'values', 'busy']) {
    Object.defineProperty(editor, name, { get: () => el[name] });
  }
  let prepare = () => {};
  editor[STANDALONE_HISTORY] = () => ({ prepare });
  editor.apply = el.apply.bind(el);
  for (const type of ['bp-agility:ops', 'bp-agility:error']) el.addEventListener(type, (event) =>
    editor.dispatchEvent(Object.assign(new window.Event(type), { detail: /** @type {any} */ (event).detail })));
  /** `told`: how often what was said before was taken away. */
  /** @type {any[]} */ const files = [], said = [], shown = [], told = [];
  const add = newPictures(doc, editor, (words) => (words ? said : told).push(words),
    (id) => shown.push(id), /** @type {any} */ (
    (_win, file, fits, given, wanted) => new Promise((done) => {
      files.push({ name: file.name, fits, given, wanted, done });
    })));
  t.after(() => { stopSaid(editor); window.close(); });
  return {
    el, doc, window, editor, files, said, shown, told,
    drop: (/** @type {string} */ after, name = 'a.jpg') => add(after, new window.File(['x'], name)),
    ids: () => el.section.blocks.map((/** @type {any} */ { id }) => id),
    page: () => JSON.stringify(el.section),
    /** What stands in the bar. */
    bar: () => [...doc.querySelector('[data-slot=agility-said-line]').children]
      .filter((node) => !(/** @type {HTMLElement} */ (node).hidden)).map((node) => node.textContent).join(' '),
    replace: () => { prepare = () => {}; },
    leave() {
      const event = new window.Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    },
  };
}

/** The last characters of the pictures that went in, from the top. @param {ReturnType<typeof open>} i */
export const landed = (i) => i.el.section.blocks.filter((/** @type {any} */ { src }) => src?.startsWith(SRC))
  .map((/** @type {any} */ { src }) => src.slice(-1)).join('');

/** A host that answers when the test says so. @param {ReturnType<typeof open>} i */
export function host(i) {
  /** @type {{ asked: number, yes?: (rev: any) => void, no?: (error: any) => void }} */ const it = { asked: 0 };
  i.el.accept = () => new Promise((yes, no) => { Object.assign(it, { yes, no, asked: it.asked + 1 }); });
  return it;
}
