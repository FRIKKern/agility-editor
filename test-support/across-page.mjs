// A page with texts one under another, a mouse that marks over several of them, and what a browser does with keys and
// the clipboard, for what such a marking can be changed to (test/change-across.test.mjs). jsdom has no highlights, so
// they are kept in a map. It says nothing of how a browser does it: that is tried in Chrome, on GitHub.
import { ok } from 'node:assert/strict';
import { draw, mouse, placeOf } from './drawn-page.mjs';
import { own, quiet, view } from './held-saves.mjs';
import { slow } from './slow-app.mjs';

/** @typedef {Record<string, any>} Any */
export const p = (/** @type {string} */ id, /** @type {string} */ text, more = {}) =>
  ({ id, type: 'paragraph', text, ...more });
export const h = (/** @type {string} */ id, /** @type {string} */ heading, more = {}) =>
  ({ id, type: 'heading', level: 2, heading, ...more });

/** One column, each block in a row of its own. @param {Any[]} blocks @param {(section: Any) => void} [change]
 * @returns {any} */
export function column(blocks, change) {
  const places = Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i + 1, 5, i + 2, 21] }]));
  const section = { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: 'article', relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places } } } };
  change?.(section);
  return section;
}

/** @type {Map<string, any>} */ const highlights = new Map();
const win = /** @type {any} */ (view);
win.CSS = { ...globalThis.CSS, highlights };
win.scrollBy = () => {};
win.Highlight = class { constructor(/** @type {Range[]} */ ...ranges) { Object.assign(this, { ranges }); } };

/** @param {any} t @param {any} me */
function drawn(t, me) {
  const { getComputedStyle } = view, { getBoundingClientRect } = view.Element.prototype;
  t.after(() => {
    view.getComputedStyle = getComputedStyle;
    view.Element.prototype.getBoundingClientRect = getBoundingClientRect;
  });
  const { editor } = me, canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas, { most: 400 });
  const hand = mouse(view, quiet);
  const input = (/** @type {any} */ at) => at.dispatchEvent(new view.Event('input', { bubbles: true }));
  /** The open text that has the focus. */
  const box = () => me.box().localName === 'textarea' ? me.box() : null;
  /** A key as a browser takes it: what nobody uses is done in the text, if that takes letters. */
  const press = async (/** @type {string} */ key, how = {}) => {
    const at = me.box(), ev = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how });
    at.dispatchEvent(ev);
    if (!ev.defaultPrevented && at === box() && !at.readOnly && !ev.metaKey && !ev.ctrlKey) {
      const { selectionStart: a, selectionEnd: b } = at;
      if ([...key].length === 1) at.setRangeText(key, a, b, 'end');
      else if (key === 'Backspace') at.setRangeText('', a === b ? Math.max(0, a - 1) : a, b, 'end');
      else if (key === 'Delete') at.setRangeText('', a, a === b ? b + 1 : b, 'end');
      input(at);
    }
    await quiet();
    return ev;
  };
  /** An event of the clipboard, and what that holds afterwards. `broken`: it takes nothing. */
  const clip = async (/** @type {string} */ type, words = '', broken = false) => {
    const ev = new view.Event(type, { bubbles: true, cancelable: true }), at = me.box();
    let held = words;
    Object.defineProperty(ev, 'clipboardData', { value: { files: [], getData: () => held,
      setData(/** @type {string} */ _, /** @type {string} */ now) {
        if (broken) throw new Error('No clipboard');
        held = now;
      } } });
    at.dispatchEvent(ev);
    if (!ev.defaultPrevented && type !== 'copy' && at === box() && !at.readOnly) {
      at.setRangeText(type === 'cut' ? '' : words, at.selectionStart, at.selectionEnd, 'end');
      input(at);
    }
    await quiet();
    return held;
  };
  return { ...me, canvas, press, clip,
    /** The button goes down before letter `n` of the open text, and comes up before letter `to` of block `id`. */
    async drag(/** @type {number} */ n, /** @type {string} */ id, /** @type {number} */ to) {
      const at = box(), from = placeOf(canvas, at.closest('[data-block-id]').dataset.blockId, n);
      await hand.down(at, from);
      // A new paragraph stands in the block above it, and is drawn in its place here.
      at.setSelectionRange(n, n);
      hand.send(at, 'pointermove', from, { buttons: 1 });
      hand.send(at, 'pointermove', placeOf(canvas, id, to), { buttons: 1 });
      hand.send(at, 'pointerup', placeOf(canvas, id, to));
      await quiet();
    },
    /** The words that are marked, by block. */
    marked: () => (highlights.get('agility')?.ranges ?? []).map((/** @type {Range} */ range) => {
      const at = range.startContainer, node = /** @type {Element} */ (at.nodeType === 3 ? at.parentElement : at);
      ok(canvas.contains(node), 'it is on the page');
      return [node.closest('[data-block-id]')?.getAttribute('data-block-id'), range.toString()];
    }),
    texts: () => editor.section.blocks.map((/** @type {any} */ at) =>
      at.heading ?? at.text ?? at.caption ?? at.label ?? at.type),
    types: () => editor.section.blocks.map((/** @type {any} */ at) => at.type),
    note: () => editor.querySelector('[data-slot=agility-key-note]').textContent,
  };
}

/** On Agility's own page. @param {any} t @param {Any[]} blocks @param {(section: Any) => void} [change] */
export const page = async (t, blocks, change) => drawn(t, await own(t, [], { section: column(blocks, change) }));
/** In an app that is asked about each step, and takes its time. @param {any} t @param {Any[]} blocks */
export const asked = async (t, blocks) => drawn(t, await slow(t, blocks));
export { quiet, view };
