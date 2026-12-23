// The block's panel with its line under the page, in jsdom, over a page of blocks: what is typed in it, what becomes of
// that on the page, and what the bar says (src/chrome/panel-line.js).
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { NARROW } from '../src/chrome/panel-add.js';
import { mountPanelLine } from '../src/chrome/panel-line.js';
import { putSaid, sayIn, stopSaid } from '../src/chrome/said-place.js';
import { createM1Page } from '../src/model/m1-page.js';
import { applyBlockPatch } from '../src/ops/patch-block.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {import('node:test').TestContext} t */
export function panelPage(t) {
  const page = createM1Page();
  // A picture with a web address, so that its field can be typed in.
  const section = { ...page, blocks: page.blocks.map((block) => block.id === 'img' ? { ...block, src: '/pier.png' }
    : block) };
  const { window } = new JSDOM(`<main><bp-agility frame="wide"><div data-slot="agility-bar"></div>
    ${section.blocks.map(({ id }) => `<div data-slot="agility-block" data-block-id="${id}" tabindex="0"></div>`)
    .join('')}</bp-agility><aside class="inspector"></aside></main>`, { pretendToBeVisual: true });
  const doc = window.document, host = /** @type {any} */ (doc.querySelector('bp-agility'));
  const aside = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  let narrow = () => {};
  const wide = { matches: true, addEventListener: (/** @type {string} */ _, /** @type {() => void} */ run) => {
    narrow = run;
  } };
  window.matchMedia = /** @type {any} */ ((/** @type {string} */ query) =>
    query === NARROW ? { matches: false } : wide);
  const tell = (/** @type {string} */ type) => host.dispatchEvent(new window.Event(`bp-agility:${type}`));
  const answer = doc.createElement('p');
  /** @type {any[]} */ const steps = [];
  const editor = Object.assign(host, {
    section, selected: [], frame: 'wide', readOnly: false, fields: [], values: undefined,
    apply(/** @type {any} */ op) {
      steps.push(op);
      host.section = applyBlockPatch(host.section, op).section;
      tell('ops');
      return true;
    },
    focusBlock(/** @type {string} */ id) {
      select(id);
      /** @type {HTMLElement | null} */ (doc.querySelector(`[data-block-id="${id}"]`))?.focus();
      return true;
    },
    deleteBlock() {
      const [gone] = host.selected;
      const { blocks } = host.section;
      host.section = { ...host.section, blocks: blocks.filter((/** @type {any} */ { id }) => id !== gone) };
      select();
      tell('ops');
      sayIn(answer, 'Deleted. Undo takes it back.');
      return true;
    },
  });
  /** @param {string} [id] */
  function select(id) {
    if (editor.selected[0] === id) return;
    editor.selected = id ? [id] : [];
    tell('select');
  }
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector: aside, getDraft: () => undefined }));
  } finally { Reflect.deleteProperty(globalThis, 'DOMParser'); }
  const panel = /** @type {HTMLElement} */ (aside.firstElementChild), name = doc.createElement('div');
  name.dataset.slot = 'agility-panel-add';
  name.append(/** @type {Element} */ (panel.querySelector('h2')));
  panel.prepend(name);
  mountPanelLine({ doc, editor, inspector: aside });
  putSaid(editor, [answer], 'answer');
  t.after(() => { stopSaid(editor); window.close(); });

  const box = (/** @type {string} */ field) => /** @type {HTMLInputElement} */ (
    panel.querySelector(`[data-block-type]:not([hidden]) [name=${field}]`) ?? panel.querySelector(`[name=${field}]`));
  const button = (/** @type {string} */ label) => /** @type {HTMLElement} */ (
    doc.querySelector(`ui-button[aria-label^="${label}"] [data-slot=button]`));
  const line = /** @type {Element} */ (doc.querySelector('[data-slot=agility-said-line]'));
  return {
    narrower: () => { wide.matches = false; narrow(); },
    doc, editor, steps, box, button, select, answer,
    block: (/** @type {string} */ id) => host.section.blocks.find((/** @type {any} */ one) => one.id === id),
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
    /** What the bar shows, once the panel has been read. */
    async said() {
      await setImmediate();
      return [...line.children].filter((node) => !(/** @type {HTMLElement} */ (node).hidden))
        .flatMap((node) => [...node.children]).filter((node) => !(/** @type {HTMLElement} */ (node).hidden))
        .map((node) => node.textContent?.trim()).filter(Boolean).join(' | ');
    },
  };
}
