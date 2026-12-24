// Add field back is one step of the author's: the field leaves the list with that step's Undo and comes back with its
// Redo, and no other step takes it along: not an agent's, held moves joined into one, or one with the same name.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { mountBindingPanel } from '../chrome/binding-mount.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { startPage } from '../../scripts/lib/start-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html.slice(html.indexOf('<body')), {
  url: 'https://example.org', pretendToBeVisual: true,
});
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
/** The newest stream of others' steps. @type {any} */ let live;
window.EventSource = /** @type {any} */ (class { constructor() { live = this; } close() {} });
await import('./bp-agility.js');
const { mountAgilityEditor } = await import('./sdk.js');
const template = document.body.cloneNode(true);

/** The start page, an article in one column. Its heading is filled from “intro”, and p1 from “lead” if asked. */
function lost(lead = false) {
  const section = /** @type {any} */ (startPage()), [h1, p1] = section.blocks;
  h1.binding = { field: 'intro' };
  if (lead) p1.binding = { field: 'lead' };
  return section;
}
const settle = async () => { for (let i = 0; i < 5; i += 1) await setImmediate(); };
/** @param {any} editor @param {'undo' | 'redo'} side @returns {string[]} */
const steps = (editor, side) =>
  editor[STANDALONE_HISTORY]().steps(side).map((/** @type {any} */ { label }) => label);
/** @param {any} editor @param {string} id @param {string} name */
async function addBack(editor, id, name) {
  editor.select([id]);
  const button = /** @type {any} */ (
    document.querySelector(`ui-button[aria-label="Add field “${name}” back"] [data-slot=button]`));
  assert.ok(button, `the panel offers “${name}” back`);
  button.click();
  await settle();
}
/** Holds Alt and presses the arrows, each a move of its own, joined into one step. */
async function heldMoves(/** @type {any} */ editor, /** @type {string} */ id) {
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
async function open({ lead = false } = {}) {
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

test('Undo takes the field out again and Redo brings it back', async () => {
  const page = await open();
  assert.deepEqual(page.fields(), ['intro']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
});

test('Undo of an agent’s step leaves the field that was added back before it', async () => {
  const page = await open();
  await page.agent('Words from Bot');
  assert.deepEqual([await page.take('undo'), page.text()], [['intro'], 'Return to the top']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual([await page.take('redo'), page.text()], [['intro'], 'Return to the top']);
  assert.deepEqual([await page.take('redo'), page.text()], [['intro'], 'Words from Bot']);
});

test('held moves are one step, and the Undo after theirs takes the field out', async () => {
  const page = await open();
  await heldMoves(page.editor, 'p1');
  assert.equal(steps(page.editor, 'undo').length, 2, 'the moves are joined');
  assert.deepEqual(await page.take('undo'), ['intro']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
  assert.deepEqual(await page.take('redo'), ['intro']);
});

test('after a reload, Undo takes the field out and Redo brings it back', async () => {
  const page = await open();
  await page.load();
  assert.deepEqual(page.fields(), ['intro']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
});

test('after a reload between Undo and Redo nobody knows the field: none is made up, and it is offered back',
  async () => {
    const page = await open();
    await page.take('undo');
    await page.load();
    assert.deepEqual(await page.take('redo'), []);
    assert.deepEqual(page.editor.section.blocks[0].binding, { field: 'intro' });
    await addBack(page.editor, 'h1', 'intro');
    assert.deepEqual(page.fields(), ['intro']);
  });

test('two fields added back, with an agent’s step between, each follow their own step', async () => {
  const page = await open({ lead: true });
  await page.agent('Words from Bot');
  await addBack(page.editor, 'p1', 'lead');
  assert.deepEqual(page.fields(), ['intro', 'lead']);
  assert.deepEqual(await page.take('undo'), ['intro']);
  assert.deepEqual([await page.take('undo'), page.text()], [['intro'], 'Return to the top']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
  assert.deepEqual([await page.take('redo'), page.text()], [['intro'], 'Words from Bot']);
  assert.deepEqual(await page.take('redo'), ['intro', 'lead']);
});

test('an agent’s step after Undo ends Redo, and the field stays out', async () => {
  const page = await open();
  await page.take('undo');
  await page.agent('Words from Bot');
  assert.equal(page.editor.redo(), false);
  assert.deepEqual(page.fields(), []);
  assert.deepEqual([await page.take('undo'), page.text()], [[], 'Return to the top']);
  assert.deepEqual([await page.take('redo'), page.text()], [[], 'Words from Bot']);
});

test('a step with the same name, or the same op, takes no field along', async () => {
  const page = await open(), name = steps(page.editor, 'undo')[0];
  assert.equal(name, 'Added field “intro” back');
  const patch = { op: 'patch-block', id: 'a1', set: { label: 'From the app' } };
  const refill = { op: 'set-block-binding', id: 'h1', field: 'intro' };
  for (const [ops, label] of /** @type {[any, string][]} */ ([[patch, name], [refill, 'Filled from intro'],
    [[patch, refill], name]])) {
    assert.equal(page.editor.apply(ops, label), true);
    await settle();
    assert.deepEqual(await page.take('undo'), ['intro'], label);
    assert.deepEqual(await page.take('redo'), ['intro'], label);
  }
});

test('in an app, the field follows its own step past held moves and a step of the app’s', async () => {
  const section = lost();
  document.body.replaceChildren(document.createElement('main'));
  const app = await mountAgilityEditor(/** @type {Element} */ (document.querySelector('main')),
    { section, fields: [], values: {} });
  const saved = async () => (await app.save()).fields.map((/** @type {any} */ { name }) => name);
  await addBack(app.editor, 'h1', 'intro');
  await heldMoves(app.editor, 'p1');
  app.editor.apply(/** @type {any} */ ({ op: 'patch-block', id: 'a1', set: { label: 'From the app' } }),
    'Added field “intro” back');
  /** @type {string[][]} */ const seen = [];
  for (const side of /** @type {const} */ (['undo', 'undo', 'undo', 'redo', 'redo', 'redo'])) {
    assert.equal(app[side](), true);
    await settle();
    seen.push(await saved());
  }
  assert.deepEqual(seen, [['intro'], ['intro'], [], ['intro'], ['intro'], ['intro']]);
});

test('Redo brings back all of the field, also what the editor doesn’t use', () => {
  const intro = { name: 'intro', title: 'Intro', type: /** @type {const} */ ('text'), required: true,
    description: 'At most two sentences.', options: { rows: 3 } };
  const section = lost();
  const editor = /** @type {any} */ (document.createElement('bp-agility'));
  document.body.replaceChildren(editor);
  editor.section = section;
  const panel = mountBindingPanel(editor, document.body, { fields: [intro] });
  editor.select(['h1']);
  panel.load({ section, fields: [] });
  /** @type {any} */ (document.querySelector('ui-button[aria-label="Add field “intro” back"] [data-slot=button]'))
    .click();
  assert.equal(editor.undo(), true);
  assert.deepEqual(panel.fields, []);
  assert.equal(editor.redo(), true);
  assert.deepEqual(panel.fields, [intro]);
});
