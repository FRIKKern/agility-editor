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
  equal(i.disabled(), false, 'a blank item does not block Apply');
  match(i.panel.textContent, /Blank item 1 is empty, so it will be dropped when the list is applied\./);
  i.edit('Blank item 1', 'New');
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
  i.edit('Field 1 label', ' Meal\t');
  equal(i.disabled(), true);
  i.edit('Submit label', '\u202e');
  equal(i.disabled(), true);
  i.edit('Title', ' RSVPs ');
  i.edit('Intro', 'Bring\u202e a friend.');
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
  match(items.closest('ui-field').textContent, /Filled from page\.words\./, 'a field with no title shows its path');
  i.edit('Items', 'Changed');
  equal(i.disabled(), true);
  i.click('Apply');
  deepEqual(i.patches, []);

  const form = { id: 'f', type: 'form', text: 'Old intro', binding };
  i.sync({ block: form, fields: [{ name: 'page.words', title: 'Page words' }] });
  const intro = i.box('Intro');
  deepEqual([intro.value, intro.readOnly, intro.hasAttribute('data-disabled')],
    ['[Page words: no value yet]', true, false]);
  match(intro.closest('ui-field').textContent, /Filled from Page words\. Stop/, 'the field is named by its title');
  i.edit('Intro', 'Changed');
  i.edit('Title', 'New title');
  i.click('Apply');
  deepEqual(i.patches, [{ op: 'patch-block', id: 'f', set: { title: 'New title' } }]);
});

test('list labels skip blanks, Enter applies then adds a focused row, and legacy checks normalize', (t) => {
  const i = mount(t);
  const block = { type: 'list', id: 'l', ordered: true, task: true,
    items: ['\u200b', { content: ' One\u202e point ', checked: 'yes' }, 'Two'] };
  i.sync({ block });
  deepEqual(['Blank item 1', 'Item 1', 'Item 2'].map((label) => i.box(label).value), ['', 'One point', 'Two']);
  i.edit('Item 1', '  One\tpoint ');
  equal(i.disabled(), true);
  const input = i.box('Item 1');
  equal(input.localName, 'input');
  const enter = (isComposing = false) => input.dispatchEvent(new i.window.KeyboardEvent('keydown',
    { key: 'Enter', isComposing, cancelable: true }));
  equal(enter(true), true);
  equal(i.box('Blank item 2'), null);
  equal(enter(), false);
  deepEqual(i.patches, [], 'Enter with nothing to apply only adds the row');
  equal(i.window.document.activeElement, i.box('Blank item 2'));
  equal(i.disabled(), true);
  i.edit('Blank item 2', 'Between\u001bpoints');
  i.edit('Item 1', 'First\u202epoint');
  match(i.panel.textContent, /Blank item 1 is empty, so it will be dropped/);
  i.click('Apply');
  deepEqual(i.patched(block).items, [{ content: 'Firstpoint', checked: false }, 'Between points', 'Two']);
});

test('moving keeps focus on the active direction, then switches at the edge', (t) => {
  const i = mount(t);
  i.sync({ block: { id: 'l', type: 'list', items: ['One', 'Two', 'Three'] } });
  const watchers = [...i.panel.querySelectorAll('ui-button [data-slot=button]')];
  for (const button of watchers) button.setAttribute('tabindex', '0');
  i.click('Move up item 3');
  equal(i.window.document.activeElement.getAttribute('aria-label'), 'Move up item 2');
  i.click('Move up item 2');
  equal(i.window.document.activeElement.getAttribute('aria-label'), 'Move down item 1');
  equal(i.box('Item 1').value, 'Three');
});
