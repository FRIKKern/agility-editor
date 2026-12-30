// Undo and Redo say what they did, in the step's own label, in the canvas's polite note; the block with focus is
// brought into view after either; a field list set after the canvas painted shows its titles at once, and an equal
// copy repaints nothing; and Publish request names Retry save while a save has failed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { lendUndo } from '../chrome/bar.js';
import { dispatchFrom, mount } from './embed-harness.mjs';
import { publishBlock, stepSaid, titlesChanged } from './history-view.js';

const MOVED = 'Moved Heading “Welcome”';
/** @type {import('../ops/place.js').PlaceOp} */
const move = { op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 4, 13] };

/** Every word under `node`, in order (the harness's elements keep text as a textContent property). */
const wordsOf = (/** @type {any} */ node) => [typeof node.textContent === 'string' ? node.textContent : '',
  ...node.childNodes.map(wordsOf)].join(' ');

function editor(section = createM1Page()) {
  const { el, doc } = mount({}, section);
  const all = (/** @type {any} */ node) => [node, ...node.childNodes.flatMap(all)];
  const find = (/** @type {string} */ slot) => all(doc.body).find((node) => node.dataset.slot === slot);
  const canvas = () => find('agility-canvas');
  const note = () => find('agility-key-note')?.textContent ?? '';
  /** @type {string[]} */ const scrolled = [];
  Object.getPrototypeOf(doc.body).scrollIntoView = function () { scrolled.push(this.dataset.blockId ?? ''); };
  const block = (/** @type {string} */ id) => all(canvas()).find((node) => node.dataset.blockId === id
    && node.dataset.slot === 'agility-block');
  return { el, canvas, note, find, scrolled, block };
}

test('the words: the step’s label, its verb in the past, one short line', () => {
  assert.equal(stepSaid('undo', `Redo ${MOVED}`), 'Undid: moved Heading “Welcome”.');
  assert.equal(stepSaid('redo', 'Undo Deleted Image 1'), 'Redid: deleted Image 1.');
  assert.equal(stepSaid('undo', 'Redo copy-agent'), 'Undid: copy-agent.', 'a label that is not a verb is kept');
  assert.equal(stepSaid('undo', 'Redo'), 'Undone.');
  assert.equal(stepSaid('redo', 'Undo'), 'Redone.');
  const long = stepSaid('undo', `Redo Edited Paragraph “${'word '.repeat(40)}”`);
  assert.ok(long.length <= 90 && long.endsWith('….'), long);
});

test('Undo and Redo each say their step once in the polite note, and nothing else changes it', () => {
  const { el, note } = editor();
  assert.equal(el.apply(move, MOVED), true);
  assert.equal(el.undo(), true);
  assert.equal(note(), 'Undid: moved Heading “Welcome”.');
  assert.equal(el.redo(), true);
  assert.equal(note(), 'Redid: moved Heading “Welcome”.');
  assert.equal(el.redo(), false, 'nothing left to redo');
  assert.equal(note(), 'Redid: moved Heading “Welcome”.', 'a press that did nothing says nothing new');
});

test('after Undo or Redo by keys, the block with focus is scrolled into view; by the bar, the page stays put; and the '
  + 'note has its own place in the bar either way', () => {
  const { el, note, find, scrolled, block } = editor();
  el.select(['h1']);
  block('h1').focus();
  el.apply(move, MOVED);
  scrolled.length = 0;
  el.undo();
  assert.deepEqual(scrolled, ['h1'], 'Undo reveals the focused block');
  assert.ok(find('agility-bar').contains(find('agility-key-note')), 'the note is in the bar');
  el.redo();
  assert.deepEqual(scrolled, ['h1', 'h1'], 'and so does Redo');
  /** @type {any} */ (el.ownerDocument).activeElement = null;
  el.undo();
  assert.deepEqual(scrolled, ['h1', 'h1'], 'focus outside the canvas: nothing scrolls');
  assert.equal(note(), 'Undid: moved Heading “Welcome”.', 'the polite region still says it');
  assert.ok(find('agility-said').contains(find('agility-key-note')), 'beside its Undo and Redo, not over them');
});

test('a field list set after the canvas painted repaints it with the field’s title', () => {
  const section = createM1Page();
  section.blocks[0] = { ...section.blocks[0], binding: { field: 'intro' } };
  const { el, canvas } = editor(section);
  assert.match(wordsOf(canvas()), /\[intro: no value yet\]/);
  el.fields = [{ name: 'intro', title: 'Intro' }];
  assert.match(wordsOf(canvas()), /\[Intro: no value yet\]/, 'no other edit needed');
  assert.doesNotMatch(wordsOf(canvas()), /\[intro:/);
});

test('a save’s equal copy of the field list repaints nothing, so a press or the page’s scroll goes on', () => {
  const section = createM1Page();
  section.blocks[0] = { ...section.blocks[0], binding: { field: 'intro' } };
  const { el, block } = editor(section), id = section.blocks[0].id;
  el.fields = [{ name: 'intro', title: 'Intro' }];
  const shown = block(id);
  el.fields = JSON.parse(JSON.stringify(el.fields));
  assert.ok(shown && block(id) === shown, 'the same blocks');
  assert.equal(titlesChanged(el.fields, [{ name: 'intro', title: 'Intro.' }]), true, 'a new title repaints');
  assert.equal(titlesChanged(el.fields, []), true, 'and so does a field gone');
});

test('while a save has failed, Publish request names the button there is: Retry save', () => {
  const { el } = editor();
  el.setAttribute('draft-unsaved', '');
  assert.equal(el.isProofClean(), false);
  assert.equal(publishBlock(/** @type {any} */ (el), /** @type {any} */ ({ proofBlock: () => '' })),
    'Retry save first');
  el.setAttribute('draft-unsaved', 'reset');
  assert.equal(publishBlock(/** @type {any} */ (el), /** @type {any} */ ({ proofBlock: () => '' })),
    'Press Undo reset first', 'an Undo reset without an answer: Retry save isn’t offered');
  el.setAttribute('draft-unsaved', 'conflict');
  assert.equal(publishBlock(/** @type {any} */ (el), /** @type {any} */ ({ proofBlock: () => '' })),
    'Load the newer version first', 'a page changed elsewhere: Load, not Retry save');
});

test('a step the page lends Redo, as Redo reset, runs while the editor has no step of its own', () => {
  const { el, note, block } = editor();
  const bar = el.querySelector('[data-slot="agility-bar"]');
  const redo = bar.querySelector('[aria-label="Redo"]');
  const slot = /** @type {HTMLElement} */ (redo.querySelector('[data-slot="button"]'));
  const shown = () => [redo.hasAttribute('disabled'), slot.title];
  /** @type {string[]} */ const ran = [];
  lendUndo(bar, { title: 'Redo reset', run: () => ran.push('reset') }, 'redo');
  assert.deepEqual(shown(), [false, 'Redo: reset']);
  slot.dispatchEvent(new Event('click'));
  dispatchFrom(slot, 'keydown', { key: 'z', metaKey: true, shiftKey: true });
  assert.deepEqual(ran, ['reset', 'reset'], 'the bar’s Redo and ⌘⇧Z both run it');
  el.select(['h1']);
  lendUndo(bar, { title: 'Undo reset', run: () => ran.push('undo') });
  for (const shiftKey of [false, true]) dispatchFrom(block('h1'), 'keydown', { key: 'z', ctrlKey: true, shiftKey });
  assert.deepEqual(ran.splice(2), ['undo', 'reset'], 'so do Ctrl+Z and Ctrl+Shift+Z on a selected block');
  lendUndo(bar, null);
  assert.equal(stepSaid('redo', 'Undo reset the page'), 'Redid: reset the page.', 'Redo reset’s words, as steps say');
  el.apply(move, MOVED);
  assert.deepEqual(shown(), [true, 'Redo'], 'a new edit comes first');
  el.undo();
  assert.deepEqual(shown(), [false, 'Redo: move Heading “Welcome”'], 'and so does the editor’s own Redo');
  slot.dispatchEvent(new Event('click'));
  assert.equal(note(), 'Redid: moved Heading “Welcome”.');
  lendUndo(bar, null, 'redo');
  assert.deepEqual(shown(), [true, 'Redo']);
  assert.deepEqual(ran, ['reset', 'reset']);
});
