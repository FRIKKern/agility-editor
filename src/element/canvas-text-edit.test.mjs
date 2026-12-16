import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundNote, cleanText, textField } from '../canvas/text-edit.js';
import {
  box, createM1Page, dispatchFrom, editing, field, flush, key, mount, node, words,
} from './text-edit-harness.mjs';

test('Enter on a selected heading edits it in place and Enter commits one undoable patch-block step', async () => {
  const { el, doc, details, enter, area } = editing('h1');
  assert.equal(enter.defaultPrevented, true);
  assert.ok(area, 'a text box is mounted in the heading');
  assert.equal(doc.activeElement, area);
  assert.equal(area.value, 'Welcome');
  assert.equal(area.getAttribute('aria-label'), 'Hero text');
  area.value = 'Hello';
  for (let i = 0; i < 3; i++) dispatchFrom(area, 'input');
  assert.equal(box(el, 'h1'), area, 'typing never re-renders the canvas (LAT-2)');
  assert.deepEqual(details('ops'), []);
  assert.equal(key(area, 'Enter').defaultPrevented, true);
  await flush();
  assert.equal(field(el, 'h1', 'heading'), 'Hello');
  assert.equal(words(el, 'h1'), 'Hello');
  assert.deepEqual(details('ops').map(({ ops }) => ops.map(({ op, id, set }) => ({ op, id, set }))),
    [[{ op: 'patch-block', id: 'h1', set: { heading: 'Hello' } }]]);
  assert.equal(doc.activeElement, node(el, 'h1'), 'focus returns to the block');
  assert.equal(el.undo(), true);
  await flush();
  assert.equal(field(el, 'h1', 'heading'), 'Welcome');
  assert.equal(words(el, 'h1'), 'Welcome');
  assert.equal(el.undo(), false, 'the edit was exactly one history entry');
  assert.equal(el.redo(), true);
  assert.equal(field(el, 'h1', 'heading'), 'Hello');
});

test('Esc cancels: the words come back, nothing is applied and focus returns to the block', async () => {
  const { el, doc, details, area } = editing('h1');
  area.value = 'Thrown away';
  assert.equal(key(area, 'Escape').defaultPrevented, true);
  dispatchFrom(area, 'blur');
  await flush();
  assert.equal(words(el, 'h1'), 'Welcome');
  assert.equal(box(el, 'h1'), undefined);
  assert.equal(doc.activeElement, node(el, 'h1'));
  assert.deepEqual(details('ops'), []);
  assert.equal(el.undo(), false);
});

test('a paragraph keeps Enter for new lines and commits on Cmd+Enter, Ctrl+Enter or blur', async () => {
  const one = editing('p1');
  one.area.value = 'First line';
  assert.equal(key(one.area, 'Enter').defaultPrevented, false);
  assert.equal(box(one.el, 'p1'), one.area, 'still editing after a plain Enter');
  assert.equal(key(one.area, 'Enter', { metaKey: true }).defaultPrevented, true);
  assert.equal(field(one.el, 'p1', 'text'), 'First line');

  const two = editing('p1');
  two.area.value = '  Second  ';
  key(two.area, 'Enter', { ctrlKey: true });
  assert.equal(field(two.el, 'p1', 'text'), 'Second');

  const three = editing('p1');
  three.area.value = 'Blurred';
  dispatchFrom(three.area, 'blur');
  assert.notEqual(field(three.el, 'p1', 'text'), 'Blurred', 'a blur commits after the current task, not inside it');
  await flush();
  assert.equal(field(three.el, 'p1', 'text'), 'Blurred');
  assert.equal(three.details('ops').length, 1);
});

test('a blank heading stays open and marked invalid on Enter, and a blank blur cancels', async () => {
  const { el, details, area } = editing('h1');
  area.value = '   ';
  key(area, 'Enter');
  assert.equal(box(el, 'h1'), area);
  assert.equal(area.getAttribute('aria-invalid'), 'true');
  dispatchFrom(area, 'input');
  assert.equal(area.hasAttribute('aria-invalid'), false);
  dispatchFrom(area, 'blur');
  await flush();
  assert.equal(words(el, 'h1'), 'Welcome');
  assert.deepEqual(details('ops'), []);
});

test('unchanged words commit nothing; a heading edit folds pasted new lines into one line', async () => {
  const same = editing('h1');
  key(same.area, 'Enter');
  assert.deepEqual(same.details('ops'), []);
  const pasted = editing('h1');
  pasted.area.value = 'Two\nlines ';
  key(pasted.area, 'Enter');
  assert.equal(field(pasted.el, 'h1', 'heading'), 'Two lines');
});

test('a double-click on the selected heading starts the same edit', () => {
  const { el, doc } = mount();
  el.focusBlock('h1');
  const ev = dispatchFrom(node(el, 'h1').childNodes[0], 'dblclick');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, box(el, 'h1'));
});

test('a trailing double-click on the host keeps the focused editor and its draft', async () => {
  const { el, doc, area, details } = editing('h1');
  area.value = 'Still writing';
  const ev = dispatchFrom(node(el, 'h1').firstElementChild, 'dblclick');
  await flush();
  assert.equal(ev.defaultPrevented, true);
  assert.ok(box(el, 'h1') === area, 'the original text box remains mounted');
  assert.equal(doc.activeElement, area);
  assert.equal(area.value, 'Still writing');
  assert.equal(dispatchFrom(area, 'dblclick').defaultPrevented, false, 'native text selection still works');
  assert.deepEqual(details('ops'), []);
});

test('a double-click the canvas caught, as a press capturing the pointer leaves it, edits the block under it', () => {
  const { el, doc } = mount();
  el.focusBlock('h1');
  const canvas = /** @type {any} */ (node(el, 'h1').parentElement);
  /** @type {any} */ (doc).elementFromPoint = (/** @type {number} */ x, /** @type {number} */ y) =>
    x === 40 && y === 20 ? node(el, 'h1').childNodes[0] : null;
  const ev = dispatchFrom(canvas, 'dblclick', { clientX: 40, clientY: 20 });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, box(el, 'h1'));
});

test('a bound block says why it is read-only and never opens a text box', () => {
  const section = createM1Page();
  section.blocks[0].binding = { field: 'title' };
  const { el, enter, area } = editing('h1', section);
  const note = 'Filled from title: edit the field, not the canvas';
  assert.equal(node(el, 'h1').title, note);
  assert.equal(node(el, 'h1').getAttribute('aria-description'), note);
  assert.equal(node(el, 'p1').getAttribute('aria-description'), null);
  assert.equal(area, undefined);
  assert.equal(enter.defaultPrevented, true);
  assert.equal(el.querySelector('[data-slot="agility-status"]').textContent, note);
  // The field has no value on this page, so the block shows the placeholder every surface shows, not stored words.
  assert.equal(words(el, 'h1'), '[title: no value yet]');
});

test('no text box when readonly, for a figure or action, while lifted, or with several blocks selected', () => {
  const readonly = mount({ readonly: '' });
  readonly.el.focusBlock('h1');
  key(readonly.doc.activeElement, 'Enter');
  assert.equal(box(readonly.el, 'h1'), undefined);
  for (const id of ['img', 'a1']) {
    const { el, doc } = mount();
    el.focusBlock(id);
    assert.equal(key(doc.activeElement, 'Enter').defaultPrevented, true);
    const status = el.querySelector('[data-slot="agility-status"]');
    assert.equal(status.textContent, 'This block has no content editor here.');
    assert.equal(doc.activeElement, node(el, id));
  }
  const lifted = mount();
  lifted.el.focusBlock('h1');
  key(lifted.doc.activeElement, ' ');
  key(lifted.doc.activeElement, 'Enter');
  assert.equal(box(lifted.el, 'h1'), undefined, 'Enter drops a lifted block instead');
  const many = mount();
  many.el.select(['h1', 'p1']);
  key(node(many.el, 'h1'), 'Enter');
  assert.equal(box(many.el, 'h1'), undefined);
});

test('the field rules: headings and paragraphs only, bound blocks noted, words cleaned', () => {
  assert.equal(textField({ type: 'heading', id: 'h' }), 'heading');
  assert.equal(textField({ type: 'paragraph', id: 'p' }), 'text');
  assert.equal(textField({ type: 'paragraph', id: 'p', heading: 'Drawn as a heading' }), null);
  assert.equal(textField({ type: 'figure', id: 'f' }), null);
  assert.equal(textField(undefined), null);
  assert.equal(textField({ type: 'paragraph', id: 'p', text: null }), 'text');
  const rich = [{ _type: 'span', text: 'Marked', marks: ['strong'] }];
  assert.equal(textField({ type: 'paragraph', id: 'p', text: rich }), null, 'rich text waits for the paper editor');
  assert.equal(textField({ type: 'paragraph', id: 'p', content: rich }), null);
  assert.equal(textField({ type: 'paragraph', id: 'p', text: 'Plain', content: rich }), 'text');
  assert.equal(textField({ type: 'heading', id: 'h', heading: { text: 'Rich' } }), null);
  assert.equal(boundNote({ type: 'heading', id: 'h' }), '');
  const titled = { type: 'heading', id: 'h', binding: { field: 'title' } };
  assert.equal(boundNote(titled, [{ name: 'title', title: 'Trail' }]),
    'Filled from Trail: edit the field, not the canvas', 'the note names the field by its title');
  assert.equal(boundNote({ type: 'heading', id: 'h', binding: {} }),
    'Filled from a document field: edit the field, not the canvas');
  assert.equal(cleanText('  a\n b \t', false), 'a b');
  assert.equal(cleanText('  a\n b \t', true), 'a\n b');
  assert.equal(cleanText(' \n ', true), '');
});
