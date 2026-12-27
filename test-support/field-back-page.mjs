// A page filled from a field it has lost, with the panel that offers the field back: Agility's own page, where an
// agent takes steps too, and an app's.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { startPage } from '../scripts/lib/start-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html.slice(html.indexOf('<body')), {
  url: 'https://example.org', pretendToBeVisual: true,
});
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
/** The newest stream of others' steps. @type {any} */ let live;
window.EventSource = /** @type {any} */ (class { constructor() { live = this; } close() {} });
await import('../src/element/bp-agility.js');
const { mountAgilityEditor } = await import('../src/element/sdk.js');
const template = document.body.cloneNode(true);

/** The start page, an article in one column. Its heading is filled from “intro”, and p1 from “lead” if asked. */
export function lost(lead = false) {
  const section = /** @type {any} */ (startPage()), [h1, p1] = section.blocks;
  h1.binding = { field: 'intro' };
  if (lead) p1.binding = { field: 'lead' };
  return section;
}
export const settle = async () => { for (let i = 0; i < 5; i += 1) await setImmediate(); };
/** @param {any} editor @param {'undo' | 'redo'} side @returns {string[]} */
export const steps = (editor, side) =>
  editor[STANDALONE_HISTORY]().steps(side).map((/** @type {any} */ { label }) => label);
/** @param {any} editor @param {string} id @param {string} name */
export async function addBack(editor, id, name) {
  editor.select([id]);
  const button = /** @type {any} */ (
    document.querySelector(`ui-button[aria-label="Add field “${name}” back"] [data-slot=button]`));
  assert.ok(button, `the panel offers “${name}” back`);
  button.click();
  await settle();
}
/** Holds Alt and presses the arrows, each a move of its own, joined into one step. */
export async function heldMoves(/** @type {any} */ editor, /** @type {string} */ id) {
  /** @type {unknown[]} */ const events = [];
  const hear = (/** @type {any} */ { detail }) => events.push(detail.history ?? 'edit');
  editor.addEventListener('bp-agility:ops', hear);
  editor.focusBlock(id);
  const key = (/** @type {string} */ type, /** @type {object} */ init) => {
    const event = new window.KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
    editor.querySelector(`[data-block-id=${id}]`).dispatchEvent(event);
  };
  for (const arrow of ['ArrowDown', 'ArrowUp']) {
    key('keydown', { key: arrow, altKey: true });
    await settle();
  }
  key('keyup', { key: 'Alt' });
  await settle();
  editor.removeEventListener('bp-agility:ops', hear);
  assert.deepEqual(events, ['edit', 'edit'], 'two moves were sent');
}

/** A page filled from “intro”, and from “lead” too if asked, fields the page has lost. Every save is answered. */
export async function open({ lead = false } = {}) {
  window.sessionStorage.clear();
  const section = lost(lead);
  /** @type {any} */
  let stored = { id: 'story', rev: '1', watch: true, section, sections: [section], fields: [], values: {} };
  const next = () => String(Number(stored.rev) + 1);
  /** @type {any} */ let editor;
  /** @type {any} */ let panel;
  const page = {
    get editor() { return editor; },
    /** Opens what is stored, with the steps this tab kept. */
    async load() {
      document.body.replaceWith(template.cloneNode(true));
      editor = document.querySelector('bp-agility');
      editor.draftStore = {
        load: async () => structuredClone(stored),
        save: async (/** @type {any} */ draft) => structuredClone(stored = { ...stored, ...draft, rev: next() }),
      };
      await bootStandalone(editor, [{ id: 'binding', mount({ details, setFields, onBusy }) {
        panel = mountBindingPanel(editor, details, { onFields: setFields });
        onBusy(busy => busy ? panel.sync() : panel.setFields(editor.fields ?? []));
        return panel.load;
      } }]);
      await settle();
    },
    /** The names in the panel's list. It is the list that is saved. */
    fields() {
      const names = (/** @type {any[]} */ list) => list.map(({ name }) => name);
      assert.deepEqual(names(stored.fields), names(panel.fields), 'the saved list is the panel’s');
      return names(panel.fields);
    },
    text: () => editor.section.blocks.find((/** @type {any} */ { id }) => id === 'a1').label,
    async take(/** @type {'undo' | 'redo'} */ side) {
      assert.equal(editor[side](), true, side);
      await settle();
      return page.fields();
    },
    async agent(/** @type {string} */ label) {
      const patch = { op: 'patch-block', id: 'a1', set: { label } }, prevRev = stored.rev;
      const [first] = stored.sections;
      const blocks = first.blocks.map((/** @type {any} */ b) => b.id === 'a1' ? { ...b, label } : b);
      const now = { ...first, blocks };
      stored = { ...stored, section: now, sections: [now], rev: next() };
      live.onmessage({ data: JSON.stringify({ prevRev, rev: stored.rev, actor: 'Bot', start: false, patch }) });
      await settle();
      assert.equal(page.text(), label);
    },
  };
  await page.load();
  await addBack(editor, 'h1', 'intro');
  return page;
}

/** Presses a button of the panel for the block. @param {any} editor @param {string} id @param {string} label */
export async function press(editor, id, label) {
  editor.select([id]);
  const button = /** @type {any} */ (document.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`));
  assert.ok(button && !button.closest('[hidden],[disabled]'), label);
  button.click();
  await settle();
}
export const STOP = 'Stop filling this block';
export const label = (/** @type {string} */ words) => ({ op: 'patch-block', id: 'a1', set: { label: words } });
/** Makes a new field in the panel, and fills the block from it.
 * @param {any} editor @param {string} id @param {string} name @param {string} title */
export async function addNew(editor, id, name, title) {
  editor.select([id]);
  for (const [box, words] of [['Field name', name], ['Field title', title]]) {
    const input = /** @type {any} */ (document.querySelector(`[aria-label="${box}"]`));
    input.value = words;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  await press(editor, id, 'Add field and fill this block');
}
/** An app with the page the author lost the field on. `saved`: the names in the list it saves. */
export async function openApp() {
  document.body.replaceChildren(document.createElement('main'));
  const app = await mountAgilityEditor(/** @type {Element} */ (document.querySelector('main')),
    { section: lost(), fields: [], values: {} });
  return { app, saved: async () => (await app.save()).fields.map((/** @type {any} */ { name }) => name) };
}

export { document, mountBindingPanel };
