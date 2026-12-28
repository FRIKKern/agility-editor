import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';
import { openBoxes } from './field-open.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function mount(t, accept = true) {
  const { window } = new JSDOM();
  const { document, KeyboardEvent, Event, CompositionEvent, FocusEvent } = window;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const blocks = [
    { id: 'h1', type: 'heading', heading: 'Welcome', level: 1 },
    { id: 'h2', type: 'heading', heading: 'Directions', level: 2 },
    { id: 'p1', type: 'paragraph', text: 'Walk north.' },
    { id: 'list', type: 'list', items: ['One', 'Two'] },
    { id: 'form', type: 'form', title: 'Sign up', text: 'Old intro', binding: { field: 'page.words' } },
    { id: 'callout', type: 'callout', tone: 'metric', title: '48%', text: 'Completed' },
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
  function edit(field, value, focus = true) {
    const box = typeof field === 'string' ? input(field) : field;
    if (focus) box.focus();
    box.value = value;
    box.dispatchEvent(new Event('input'));
  }
  function enter(field, options = {}) {
    const target = typeof field === 'string' ? input(field) : field;
    return target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...options }));
  }
  function composition(name, phase) {
    input(name).dispatchEvent(new CompositionEvent('composition' + phase));
  }
  select('h1');
  const windowBlur = (name) => input(name).dispatchEvent(new FocusEvent('blur'));
  return { blocks, calls, composition, edit, enter, input, outside, panel, select, status, windowBlur };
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
  assert.match(i.status.textContent, /A letter in it was not finished/);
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

test('a same-id switch from a metric to a plain callout clears the old composition', (t) => {
  const i = mount(t);
  i.select('callout');
  i.composition('metricFigure', 'start');
  i.edit('metricFigure', '庭');
  const at = i.blocks.findIndex(({ id }) => id === 'callout');
  i.blocks[at] = { ...i.blocks[at], tone: undefined };
  i.select('callout');
  assert.deepEqual(i.calls, []);
  assert.equal(i.input('title').value, '48%');
  i.edit('title', 'Garden update');
  assert.equal(i.enter('title'), false);
  assert.deepEqual(i.calls, [[{ op: 'patch-block', id: 'callout', set: { title: 'Garden update' } }, false]]);
});

test('window blur retains the focused draft until an in-page blur', (t) => {
  const i = mount(t);
  i.edit('heading', 'New heading');
  i.windowBlur('heading');
  assert.equal(i.input('heading').matches(':focus'), true);
  assert.equal(i.input('heading').value, 'New heading');
  assert.deepEqual(i.calls, []);
  i.outside.focus();
  assert.equal(i.calls.length, 1);
  assert.equal(i.blocks[0].heading, 'New heading');
});

test('Enter on a bound field leaves another field’s draft alone', (t) => {
  const i = mount(t);
  i.select('form');
  assert.equal(i.input('form-intro').readOnly, true);
  i.input('form-intro').focus();
  i.edit('form-title', 'Trail survey', false);
  assert.equal(i.enter('form-intro', { ctrlKey: true }), true);
  assert.deepEqual(i.calls, []);
});

test('a cleared list item is dropped on leaving, and Enter applies, then adds a focused row', (t) => {
  const i = mount(t);
  i.select('list');
  i.edit('list-item', '');
  assert.equal(i.input('list-item').hasAttribute('data-invalid'), false, 'a blank item is not an error');
  i.select('h1');
  assert.deepEqual(i.calls, [[{ op: 'patch-block', id: 'list', set: { items: ['Two'] } }, false]]);
  assert.doesNotMatch(i.status.textContent, /wasn’t applied/);
  i.select('list');
  i.edit('list-item', 'First');
  assert.equal(i.enter('list-item'), false);
  assert.deepEqual(i.blocks[3].items, ['First']);
  const rows = () => /** @type {HTMLInputElement[]} */ ([...i.panel.querySelectorAll('input[name=list-item]')]);
  assert.deepEqual(rows().map((row) => row.value), ['First', '']);
  const added = rows()[1];
  assert.equal(added.matches(':focus'), true);
  i.edit(added, 'Between');
  assert.equal(i.enter(added, { ctrlKey: true }), false);
  assert.deepEqual(i.blocks[3].items, ['First', 'Between']);
  assert.equal(i.calls.length, 3);
  assert.equal(added.isConnected, true, 'the applied row is kept, not redrawn');
  assert.equal(added.matches(':focus'), true);
});

test('a layout change still waits for the heading after the Enter that finishes a letter', (t) => {
  const i = mount(t);
  const doc = i.panel.ownerDocument;
  const canvas = doc.body.appendChild(doc.createElement('div'));
  const waits = (options) => {
    const boxes = openBoxes(doc.body, canvas);
    try {
      i.enter('heading', { bubbles: true, ...options });
      return boxes.wait(() => assert.fail('the layout was released'));
    } finally { boxes.destroy(); }
  };
  i.composition('heading', 'start');
  i.edit('heading', '庭');
  assert.equal(waits({ isComposing: true }), true);
  i.composition('heading', 'end');
  assert.equal(waits({ keyCode: 229, isComposing: false }), true);
  assert.equal(i.input('heading').value, '庭');
  assert.deepEqual(i.calls, []);
  assert.equal(waits({}), false);
  assert.deepEqual(i.calls, [[{ op: 'patch-block', id: 'h1', set: { heading: '庭' } }, false]]);
});
