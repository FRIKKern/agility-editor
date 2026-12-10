import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function mount(t, accept = true) {
  const { window } = new JSDOM();
  const { document, KeyboardEvent, Event, CompositionEvent } = window;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const blocks = [
    { id: 'h1', type: 'heading', heading: 'Welcome', level: 1 },
    { id: 'h2', type: 'heading', heading: 'Directions', level: 2 },
    { id: 'p1', type: 'paragraph', text: 'Walk north.' },
    { id: 'list', type: 'list', items: ['One'] },
  ];
  const calls = [];
  const { panel, sync } = createBlockInspector(document, {
    onPatch(patch, explicit) {
      calls.push([patch, explicit]);
      if (!accept) return false;
      Object.assign(blocks.find(({ id }) => id === patch.id), patch.set);
      select(selected);
      return true;
    },
  });
  document.body.append(panel);
  const outside = document.body.appendChild(document.createElement('div'));
  outside.tabIndex = -1;
  const status = panel.querySelector('[data-slot=agility-block-errors]');
  const input = (name) => /** @type {HTMLInputElement | HTMLTextAreaElement} */ (
    panel.querySelector(`[data-block-type]:not([hidden]) [name=${name}]`));
  let selected;
  function select(id) {
    selected = id;
    sync({ block: blocks.find((block) => block.id === id) ?? null });
  }
  function edit(name, value) {
    const box = input(name);
    box.focus();
    box.value = value;
    box.dispatchEvent(new Event('input'));
  }
  function enter(name, options = {}) {
    return input(name).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...options }));
  }
  function composition(name, phase) {
    input(name).dispatchEvent(new CompositionEvent('composition' + phase));
  }
  select('h1');
  return { blocks, calls, composition, edit, enter, input, outside, panel, select, status };
}

test('Enter and blur apply once and keep keyboard focus on its intended target', (t) => {
  const i = mount(t);
  i.edit('heading', 'Spring garden day');
  assert.equal(i.enter('heading'), false);
  assert.equal(i.input('heading').matches(':focus'), true);
  i.edit('level', '3');
  i.outside.focus();
  i.select('p1');
  assert.deepEqual(i.calls, [
    [{ op: 'patch-block', id: 'h1', set: { heading: 'Spring garden day' } }, false],
    [{ op: 'patch-block', id: 'h1', set: { level: 3 } }, false],
  ]);
  assert.equal(i.outside.matches(':focus'), true);
  i.edit('text', 'Walk north.\nTurn right.');
  assert.equal(i.enter('text'), true);
  assert.equal(i.calls.length, 2);
  assert.equal(i.enter('text', { ctrlKey: true }), false);
  assert.equal(i.blocks[2].text, 'Walk north.\nTurn right.');
});

test('selection leaves invalid fields recoverable, even between headings', (t) => {
  const i = mount(t);
  i.edit('heading', '');
  i.edit('level', '3');
  i.select('h2');
  assert.equal(i.input('heading').value, 'Directions');
  assert.deepEqual(i.calls, []);
  assert.match(i.status.textContent, /Heading on “Welcome” wasn’t applied. Heading cannot be empty./);
  i.select('h1');
  assert.equal(i.input('heading').value, '');
  assert.equal(i.input('level').value, '3');
  assert.equal(i.input('heading').hasAttribute('data-invalid'), true);
  i.edit('heading', 'Spring garden day');
  i.select('h2');
  assert.equal(i.status.textContent, '');
  const patch = { op: 'patch-block', id: 'h1', set: { heading: 'Spring garden day', level: 3 } };
  assert.deepEqual(i.calls, [[patch, false]]);
});

test('IME guards Enter, blur and selection while keeping the draft', (t) => {
  const i = mount(t);
  i.composition('heading', 'start');
  i.edit('heading', '庭');
  assert.equal(i.enter('heading', { isComposing: true }), true);
  assert.equal(i.enter('heading'), true);
  i.outside.focus();
  i.select('p1');
  assert.deepEqual(i.calls, []);
  assert.match(i.status.textContent, /Text composition was in progress/);
  i.select('h1');
  assert.equal(i.input('heading').value, '庭');
  i.composition('heading', 'start');
  i.composition('heading', 'end');
  assert.equal(i.enter('heading'), false);
  assert.equal(i.blocks[0].heading, '庭');
});

test('a refused automatic patch remains recoverable', (t) => {
  const i = mount(t, false);
  i.edit('heading', 'New heading');
  i.select('p1');
  assert.equal(i.calls.length, 1);
  assert.match(i.status.textContent, /The editor could not apply the change/);
  i.select('h1');
  assert.equal(i.input('heading').value, 'New heading');
});

test('an invalid list item survives changing selection and Enter applies it once fixed', (t) => {
  const i = mount(t);
  i.select('list');
  i.edit('list-item', '');
  i.select('h1');
  assert.match(i.status.textContent, /Enter item text or remove this item/);
  i.select('list');
  assert.equal(i.input('list-item').value, '');
  assert.equal(i.input('list-item').hasAttribute('data-invalid'), true);
  i.edit('list-item', 'Two');
  assert.equal(i.enter('list-item'), false);
  assert.deepEqual(i.blocks[3].items, ['Two']);
  assert.equal(i.panel.querySelectorAll('[name=list-item]').length, 1);
});
