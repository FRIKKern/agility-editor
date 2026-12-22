// The editor with "Fill from a field" in a jsdom page: the block types an author can fill, and the panel's controls
// pressed as an author presses them. No shell, so an edit settles at once; `saving` stands in for a save that runs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<!doctype html><main></main>', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: (id) => id } });
await import('../src/element/bp-agility.js');
const { displayBlock, readerGap } = await import('../src/model/bound-display.js');
const { mountBindingPanel } = await import('../src/chrome/binding-mount.js');

/** What each type's field takes over: its words, or a button's link. */
export const FILLED = [
  { type: 'heading', words: 'Harbour notes', block: { heading: 'Harbour notes', level: 1 } },
  { type: 'paragraph', words: 'The first boats leave at six.', block: { text: 'The first boats leave at six.' } },
  { type: 'quote', words: 'The sea sets the clock.', block: { text: 'The sea sets the clock.', attribution: 'Ada' } },
  { type: 'callout', words: 'Bring a coat.', block: { title: 'Cold mornings', slots: { body: 'Bring a coat.' } } },
  { type: 'action', words: '#boats', block: { label: 'See the boats', href: '#boats' }, next: '/boats' },
];
export const EMPTY = { heading: { heading: '', level: 1 }, paragraph: { text: '' }, quote: { text: '' },
  callout: { title: 'Cold mornings', text: '' }, action: { label: 'See the boats' } };

/** @param {{ id: string, type: string, [key: string]: unknown }[]} blocks */
export function sectionOf(blocks) {
  const places = Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i + 1, 1, i + 2, 13] }]));
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 12, ref: true, places } }, relations: [] } };
}

/** @param {import('node:test').TestContext} t @param {any[]} blocks
 * @param {{ fields?: any[], values?: Record<string, unknown> }} [draft] */
export function mountWords(t, blocks, { fields = [], values = {} } = {}) {
  const main = document.querySelector('main'), editor = /** @type {any} */ (document.createElement('bp-agility'));
  const details = document.createElement('div');
  main.replaceChildren(editor, details);
  editor.values = values;
  editor.section = sectionOf(blocks);
  const panel = mountBindingPanel(editor, details, { fields });
  t.after(() => { panel.destroy(); main.replaceChildren(); });
  const get = (/** @type {string} */ selector) => /** @type {any} */ (details.querySelector(selector));
  const box = () => get('[data-slot=agility-field-words] textarea');
  const type = (/** @type {any} */ input, /** @type {string} */ words) => {
    input.focus();
    input.value = words;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const click = (/** @type {string} */ label) => {
    const button = get(`ui-button[aria-label="${label}"] [data-slot=button]`);
    assert.ok(button && !button.closest('[hidden],[disabled]'), `${label} can be pressed`);
    button.click();
  };
  return {
    editor, panel, get, box, type, click, document, window,
    block: (id = 'b0') => editor.section.blocks.find((/** @type {any} */ each) => each.id === id),
    canvas: (id = 'b0') => editor.querySelector(`[data-block-id=${id}]`),
    note: () => get('[data-slot=agility-field-words] ui-field-description').textContent,
    error: () => get('[data-slot=agility-field-words] ui-field-error:not([hidden])')?.textContent ?? '',
    boxShown: () => !get('[data-slot=agility-field-words]').hidden,
    key: (/** @type {any} */ node, /** @type {string} */ key, more = {}) => node.dispatchEvent(
      new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })),
    create(name = 'story', title = 'Story') {
      type(get('input[aria-label="Field name"]'), name);
      type(get('input[aria-label="Field title"]'), title);
      click('Add field and fill this block');
    },
    async pick(/** @type {string} */ name) {
      const select = get('ui-select[aria-label="Document field"]');
      select.value = name;
      select.dispatchEvent(new Event('valuechange'));
      await Promise.resolve();
      click('Fill this block');
    },
  };
}

/** What a reader gets from the block: its words and a button's link. */
export const read = (/** @type {any} */ ui, id = 'b0') => {
  const shown = /** @type {any} */ (displayBlock(ui.block(id), ui.editor.values, ui.editor.fields));
  return { gap: readerGap(ui.block(id), ui.editor.values, ui.editor.fields).message, href: shown.href,
    canvas: ui.canvas(id).textContent };
};
export const state = (/** @type {any} */ { editor }) => structuredClone({ section: editor.section, values: editor.values });
