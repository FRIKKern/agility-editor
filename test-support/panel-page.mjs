// The block's panel with its line under the page, in jsdom, over the real editor: what is typed in it, what becomes of
// that on the page, where the focus goes, and what the bar says (src/chrome/panel-line.js).
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { NARROW } from '../src/chrome/panel-add.js';
import { ROOMY, TIGHT } from '../src/chrome/panel-move.js';
import { createM1Page } from '../src/model/m1-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
window.scrollBy = () => {};
const { document: doc, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
await import('../src/element/bp-agility.js');
const { mountBlockInspector } = await import('../src/chrome/block-inspector-row.js');
const { mountPanelLine } = await import('../src/chrome/panel-line.js');
const { putSaid } = await import('../src/chrome/said-place.js');
const { keepsWords } = await import('../src/element/keeps-words.js');
const { sayKey } = await import('../src/element/key-note.js');

/** @param {import('node:test').TestContext} t @param {Record<string, object>} [set] what a block has, by its id
 * @param {boolean} [roomy] whether a wide window has room for Move up and Move down in the line
 * @param {boolean} [tight] whether a phone has none, as with very large text */
export function panelPage(t, set = {}, roomy = true, tight = false) {
  let narrow = () => {};
  const wide = { matches: true, addEventListener: (/** @type {string} */ _, /** @type {() => void} */ run) => {
    narrow = run;
  } };
  window.matchMedia = /** @type {any} */ ((/** @type {string} */ query) =>
    query === TIGHT ? { matches: tight } : query === NARROW || (query === ROOMY && !roomy) ? { matches: false } : wide);
  const page = createM1Page(), main = doc.createElement('main');
  // A picture with a web address, so that its field can be typed in.
  const own = /** @type {Record<string, object>} */ ({ img: { src: '/pier.png' }, ...set });
  main.innerHTML = '<bp-agility frame="wide"></bp-agility><aside class="inspector"></aside>';
  doc.body.replaceChildren(main);
  const editor = /** @type {any} */ (main.querySelector('bp-agility'));
  const aside = /** @type {HTMLElement} */ (main.querySelector('.inspector'));
  editor.section = { ...page, blocks: page.blocks.map((block) => ({ ...block, ...own[block.id] })) };
  /** @type {any[]} */ const steps = [];
  editor.addEventListener('bp-agility:ops', (/** @type {any} */ { detail }) => steps.push(detail.ops));
  mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector: aside, getDraft: () => undefined }));
  const panel = /** @type {HTMLElement} */ (aside.firstElementChild), name = doc.createElement('div');
  name.dataset.slot = 'agility-panel-add';
  name.append(/** @type {Element} */ (panel.querySelector('h2')));
  panel.prepend(name);
  mountPanelLine({ doc, editor, inspector: aside, keeps: keepsWords(editor, aside),
    say: (words) => sayKey(main.querySelector('[data-slot=agility-canvas]'), words) });
  const answer = doc.createElement('p');
  putSaid(editor, [answer], 'answer');
  t.after(() => main.remove());

  const box = (/** @type {string} */ field) => /** @type {HTMLInputElement} */ (
    panel.querySelector(`[data-block-type]:not([hidden]) [name=${field}]`) ?? panel.querySelector(`[name=${field}]`));
  const button = (/** @type {string} */ label) => /** @type {HTMLElement} */ (
    doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`) ??
    doc.querySelector(`ui-button[aria-label^="${label}"] [data-slot=button]`));
  const line = /** @type {Element} */ (doc.querySelector('[data-slot=agility-said-line]'));
  return {
    doc, editor, steps, box, button, answer,
    narrower: () => { wide.matches = false; narrow(); },
    select: (/** @type {string[]} */ ...ids) => editor.select(ids),
    block: (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ one) => one.id === id),
    open: () => aside.hasAttribute('data-open'),
    /** The author types in a field of the panel. @param {string} field @param {string} value */
    type(field, value) {
      box(field).focus();
      box(field).value = value;
      box(field).dispatchEvent(new window.Event('input', { bubbles: true }));
    },
    /** A press takes the focus from the field it was in first. @param {string} label */
    press(label) {
      /** @type {HTMLElement | null} */ (doc.activeElement)?.blur();
      button(label).click();
    },
    /** @param {HTMLElement} at @param {string} name */
    key(at, name) {
      at.focus();
      at.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    },
    /** The block that has the focus. */
    focused: () => doc.activeElement?.getAttribute('data-block-id'),
    /** What the bar shows, once the panel has been read. */
    async said() {
      await setImmediate();
      return [...line.children].filter((node) => !(/** @type {HTMLElement} */ (node).hidden))
        .flatMap((node) => [...node.children]).filter((node) => !(/** @type {HTMLElement} */ (node).hidden))
        .map((node) => node.textContent?.trim()).filter(Boolean).join(' | ');
    },
  };
}
