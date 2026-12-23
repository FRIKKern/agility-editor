// The host locks the page while there are words in the panel's fields (docs/TEXT-OWNER.md, "Host sets readOnly"): the
// panel says so and that they are still there, and none of them go, whatever the author chooses meanwhile.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const LOCKED = 'This page can’t be edited now. Your words are still in the panel. Copy them, or wait.';
const HEADING = { id: 'h', type: 'heading', level: 2, heading: 'Lamps' };
const LIST = { id: 'l', type: 'list', items: ['One', 'Two'] };
const FORM = { id: 'f', type: 'form', title: 'Write to us', questions: [{ id: 'q', type: 'text', prompt: 'Name' }] };
const BLOCKS = [HEADING, LIST, FORM, { id: 'p', type: 'paragraph', text: 'Elsewhere' }];

function mount(t) {
  const { window } = new JSDOM('');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => { Reflect.deleteProperty(globalThis, 'DOMParser'); window.close(); });
  const patches = [], doc = window.document, available = new Set(BLOCKS.map(({ id }) => id));
  const inspector = createBlockInspector(doc, { onPatch: (patch) => { patches.push(patch); return true; } });
  doc.body.append(inspector.panel);
  let id = 'p', shut = false;
  const sync = (chosen = false) => inspector.sync(
    { block: BLOCKS.find((block) => block.id === id), readOnly: shut, shut }, available, chosen);
  const box = (/** @type {string} */ label) => /** @type {HTMLInputElement} */ (inspector.panel.querySelector(
    `[data-block-type]:not([hidden]) :is(input, textarea)[aria-label="${label}"]`));
  return { inspector, patches, box,
    choose(next) { id = next; sync(true); },
    lock(on) { shut = on; sync(); },
    type(label, words) {
      box(label).value = words;
      box(label).dispatchEvent(new window.Event('input', { bubbles: true }));
    },
    status: () => inspector.panel.querySelector('[data-slot=agility-block-errors]').textContent,
    applies: () => !inspector.panel.querySelector('ui-button[aria-label=Apply] [data-slot=button]')
      .hasAttribute('data-disabled'),
    held: () => inspector.held().map(({ where, words }) => `${where}: ${words}`) };
}

for (const [id, label, words, where] of [['h', 'Heading', 'Lamps and shades', 'Heading “Lamps”, Heading'],
  ['l', 'Item 2', 'Two and more', null], ['f', 'Question 1', 'Your name', null]]) {
  test(`a lock over words in ${label}: told, kept while another block is chosen, and applied when it is over`, (t) => {
    const i = mount(t);
    i.choose(id);
    i.lock(true);
    equal(i.status(), '', 'nothing is written, so nothing is said');
    i.lock(false);
    i.type(label, words);
    i.lock(true);
    equal(i.status(), LOCKED);
    equal(i.held().length, 1);
    match(i.held()[0], new RegExp(`, ${label}: ${words}$`));
    if (where) equal(i.held()[0], `${where}: ${words}`);
    i.choose('p');
    match(i.status(), /wasn’t applied\. .*Select the block to return to it\.$/);
    equal(i.held().length, 1, 'the words are kept for the block');
    i.choose(id);
    equal(i.box(label).value, words, 'and come back with it');
    equal(i.status(), LOCKED);
    deepEqual(i.patches, []);
    i.lock(false);
    equal(i.status(), '');
    equal(i.box(label).value, words);
    ok(i.applies());
    i.choose('p');
    equal(i.patches.length, 1);
    ok(JSON.stringify(i.patches[0].set).includes(words));
  });
}

test('a page that is locked and unlocked with nothing written says nothing, and keeps nothing', (t) => {
  const i = mount(t);
  i.choose('l');
  i.lock(true);
  i.choose('h');
  i.lock(false);
  deepEqual([i.status(), i.held(), i.patches], ['', [], []]);
});
