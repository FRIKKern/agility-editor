import { deepEqual, equal, match } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { applyBlockPatch } from '../ops/patch-block.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @typedef {import('../model/types.js').Block} Block */

function mount(t) {
  const { window } = new JSDOM('');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => Reflect.deleteProperty(globalThis, 'DOMParser'));
  const patches = [];
  const { panel, sync } = createBlockInspector(window.document, { onPatch: (patch) => patches.push(patch) });
  window.document.body.append(panel);
  const slot = (label) => panel.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`);
  const box = (label) => /** @type {HTMLInputElement} */ (panel.querySelector(
    `[data-block-type]:not([hidden]) [aria-label="${label}"]:is(input,textarea)`));
  return {
    box, panel, sync, patches, window,
    edit(label, value) {
      const input = box(label);
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
    },
    click: (label) => slot(label).dispatchEvent(new window.Event('click')),
    disabled: () => slot('Apply').hasAttribute('data-disabled'),
    patched: (/** @type {Block} */ block) => applyBlockPatch({ id: 's', blocks: [block], layout: [] }, patches.at(-1))
      .section.blocks[0],
  };
}

test('list drafts keep rich text and sublists while editing plain text, checks and order', (t) => {
  const i = mount(t);
  const rich = [{ text: 'Marked', marks: ['strong'] }];
  const children = [{ type: 'list', ordered: true, start: 2, items: ['Nested'] }];
  const block = { type: 'list', id: 'l', task: true, items: [rich, { content: 'Plain', children }, 3] };
  i.sync({ block });
  equal(i.panel.querySelector('[data-slot=agility-block-empty]').hasAttribute('hidden'), true);
  deepEqual([i.box('Item 1').value, i.box('Item 1').readOnly], ['Marked', true]);
  match(i.panel.textContent, /2\. Nested/);
  i.edit('Item 1', 'Beyond the lock');
  equal(i.disabled(), true);
  i.edit('Item 2', '');
  equal(i.disabled(), true);
  match(i.panel.textContent, /Enter item text/);
  i.edit('Item 2', 'Edited');
  const completed = i.panel.querySelector('ui-checkbox[aria-label="Item 2 completed"]');
  completed.setAttribute('default-checked', '');
  completed.dispatchEvent(new i.window.Event('checkedchange'));
  i.click('Move up item 2');
  i.click('Add item');
  equal(i.disabled(), true);
  i.edit('Item 4', 'New');
  i.click('Remove item 3');
  i.click('Apply');
  deepEqual(i.patched(block).items, [{ content: 'Edited', children, checked: true }, rich, 'New']);
});

test('form fields read aliases and patch cleaned words without losing metadata', (t) => {
  const i = mount(t);
  const questions = [null, { id: 'q1', type: 'single', label: 'Meal', options: ['Fish'], placeholder: 'Choose' }];
  const block = { id: 'f', type: 'form', description: 'Original', questions, submit: { label: 'Go', href: '/rsvp' } };
  i.sync({ block });
  const labels = ['Title', 'Intro', 'Field 1 label', 'Field 1 placeholder', 'Submit label'];
  deepEqual(labels.map((label) => i.box(label).value), ['', 'Original', 'Meal', 'Choose', 'Go']);
  i.edit('Submit label', '\u202e');
  equal(i.disabled(), true);
  i.edit('Title', ' RSVPs ');
  i.edit('Intro', 'Bring\u202ea friend.');
  i.edit('Field 1 label', 'Main\u001bdish');
  i.edit('Field 1 placeholder', 'Pick\t one');
  i.edit('Submit label', ' Send ');
  i.click('Apply');
  deepEqual(i.patched(block), { ...block, title: 'RSVPs', description: 'Bring a friend.',
    questions: [null, { ...questions[1], label: 'Main dish', placeholder: 'Pick one' }],
    submit: { ...block.submit, label: 'Send' } });
});

test('bound list items and form intro show the binding read-only and stay out of Apply', (t) => {
  const i = mount(t);
  const binding = { field: 'page.words' };
  i.sync({ block: { id: 'l', type: 'list', items: ['Hidden words'], binding } });
  const items = i.box('Items');
  deepEqual([items.value, items.readOnly, items.hasAttribute('data-disabled')],
    ['[page.words: no value yet]', true, false]);
  match(items.closest('ui-field').textContent, /Bound to the field page\.words\./);
  i.edit('Items', 'Changed');
  equal(i.disabled(), true);
  i.click('Apply');
  deepEqual(i.patches, []);

  const form = { id: 'f', type: 'form', text: 'Old intro', binding };
  i.sync({ block: form });
  const intro = i.box('Intro');
  deepEqual([intro.value, intro.readOnly, intro.hasAttribute('data-disabled')],
    ['[page.words: no value yet]', true, false]);
  match(intro.closest('ui-field').textContent, /Bound to the field page\.words\./);
  i.edit('Intro', 'Changed');
  i.edit('Title', 'New title');
  i.click('Apply');
  deepEqual(i.patches, [{ op: 'patch-block', id: 'f', set: { title: 'New title' } }]);
});
