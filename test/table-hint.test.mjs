import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createNewPage } from '../src/model/new-page.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';
import { mouse } from '../test-support/drawn-page.mjs';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const HERE = 'You can’t edit this content here.';
const CHOOSE = 'Choose a block to edit it here.';
const CLICK = CHOOSE + ' Click its words to write in the page.';
const TAP = CHOOSE + ' Tap its words twice to write in the page.';
const TABLE = { id: 'h1', type: 'table', rows: [['Sunday', '10']] };

async function open(t, first = TABLE) {
  const page = initialPage().sections[0];
  page.blocks[0] = first;
  const p = await ownPage(t, page);
  const canvas = p.editor.querySelector('[data-slot=agility-canvas]');
  const hand = (kind) => mouse(p.document.defaultView, settled, kind);
  return { ...p, canvas, hand };
}

function hint(p) {
  const note = p.document.querySelector('[data-slot=agility-block-empty]');
  ok(note);
  return note.hidden ? null : note.textContent;
}

async function ask(p, key) {
  const status = p.document.querySelector('[data-slot=agility-inspector-edit-status]');
  equal(status.textContent, '');
  deepEqual(p.editor.selected, ['h1']);
  equal(p.at().dataset.blockId, 'h1');
  await p.key(key);
  equal(status.textContent, 'This block has no editable content in the inspector.');
  equal(p.canvas.querySelector('[data-slot=agility-text]'), null);
  return hint(p);
}

for (const key of ['Enter', 'F2']) test('table by arrow and ' + key, async (t) => {
  const p = await open(t);
  p.editor.focusBlock('p1');
  await p.key('ArrowUp');
  equal(await ask(p, key), HERE);
});

test('the canvas describes editing as conditional', async (t) => {
  const p = await open(t);
  match(p.canvas.getAttribute('aria-description'), /Enter or F2 edits the block when possible\./);
});

for (const kind of ['mouse', 'touch']) {
  test(kind + ' on a table cell chooses the table without opening a text', async (t) => {
    const p = await open(t);
    const cell = p.canvas.querySelector('td');
    equal(cell.textContent, 'Sunday');
    await p.hand(kind).click(cell);
    deepEqual(p.editor.selected, ['h1']);
    equal(p.canvas.querySelector('[data-slot=agility-text]'), null);
    equal(hint(p), HERE);
  });

  test(kind + ' on the margin clears the choice and explains how to write', async (t) => {
    const p = await open(t);
    p.editor.focusBlock('h1');
    deepEqual(p.editor.selected, ['h1']);
    await p.hand(kind).click(p.canvas);
    deepEqual(p.editor.selected, []);
    equal(hint(p), kind === 'mouse' ? CLICK : TAP);
  });
}

const fields = ['action', 'callout', 'figure', 'form', 'heading', 'image', 'list', 'paragraph', 'quote'];
for (const type of [...Object.keys(TYPE_CONTRACTS), 'custom']) {
  if (fields.includes(type) || type === 'table') continue;
  test(type + ' has no inspector fields', async (t) => {
    const p = await open(t, { id: 'h1', type, text: 'Sunday' });
    const block = p.canvas.querySelector('[data-block-id=h1]');
    await p.hand('mouse').click(block.firstElementChild);
    deepEqual(p.editor.selected, ['h1']);
    equal(p.canvas.querySelector('[data-slot=agility-text]'), null);
    const hints = [hint(p)];
    for (const key of ['Enter', 'F2']) {
      p.editor.focusBlock('p1');
      await p.key('ArrowUp');
      hints.push(await ask(p, key));
    }
    deepEqual(hints, [HERE, HERE, HERE]);
  });
}

test('the hint stays hidden for every kind with fields', async (t) => {
  const p = await open(t);
  for (const type of fields) {
    const page = initialPage().sections[0];
    page.blocks[0] = { id: 'h1', type, text: 'Sunday' };
    p.editor.section = page;
    p.editor.focusBlock('h1');
    deepEqual(p.editor.selected, ['h1']);
    equal(hint(p), null, type);
    equal(p.document.querySelector('[data-slot=agility-block-empty]').textContent, CLICK, type);
  }
});

test('from a table to a paragraph and back', async (t) => {
  const p = await open(t);
  p.editor.focusBlock('h1');
  await p.key('ArrowDown');
  deepEqual(p.editor.selected, ['p1']);
  equal(p.field('text').value, 'Another paragraph');
  equal(hint(p), null);
  await p.key('ArrowUp');
  deepEqual(p.editor.selected, ['h1']);
  equal(hint(p), HERE);
});

test('the hint waits until the open paragraph closes', async (t) => {
  const p = await open(t);
  p.editor.focusBlock('p1');
  await p.key('Enter');
  const box = p.canvas.querySelector('[data-slot=agility-text]');
  ok(box);
  const note = p.document.querySelector('[data-slot=agility-block-empty]');
  equal(note.textContent, CLICK);
  p.editor.select(['h1']);
  await settled();
  deepEqual(p.editor.selected, ['h1']);
  equal(p.at(), box);
  equal(note.textContent, CLICK);
  box.blur();
  await settled();
  equal(box.isConnected, false);
  deepEqual(p.editor.selected, ['h1']);
  equal(hint(p), HERE);
});

test('several chosen including a table', async (t) => {
  const p = await open(t);
  p.editor.focusBlock('h1');
  await p.hand('mouse').click(p.canvas.querySelector('[data-block-id=p1]'), { x: 0, y: 0 }, { shiftKey: true });
  deepEqual(p.editor.selected, ['h1', 'p1']);
  equal(hint(p), 'Choose one of them to edit its content.');
});

test('a blank page', async (t) => {
  const p = await ownPage(t, createNewPage(), {}, { touch: true });
  deepEqual(p.editor.selected, []);
  equal(hint(p), CHOOSE);
});

test('the empty page box', async (t) => {
  const page = initialPage().sections[0];
  page.blocks = [];
  for (const frame of Object.values(page.layout.frames)) frame.places = {};
  const p = await ownPage(t, page);
  ok(p.editor.querySelector('[data-slot=agility-canvas-empty]'));
  equal(hint(p), 'This page has no blocks yet. Use Start again on the canvas for a page to write on.');
});

test('deleting a table, Undo and Redo follow the saved choice', async (t) => {
  const p = await open(t);
  p.editor.focusBlock('h1');
  await p.key('Delete');
  await p.s.settle();
  deepEqual(p.s.page.section.blocks.map(b => b.id), ['p1']);
  deepEqual(p.editor.selected, ['p1']);
  equal(hint(p), null);
  await p.key('z', { ctrlKey: true });
  await p.s.settle();
  deepEqual(p.s.page.section.blocks[0], TABLE);
  deepEqual(p.editor.selected, ['h1']);
  const restored = hint(p);
  await p.key('z', { ctrlKey: true, shiftKey: true });
  await p.s.settle();
  deepEqual(p.s.page.section.blocks.map(b => b.id), ['p1']);
  deepEqual(p.editor.selected, ['p1']);
  equal(hint(p), null);
  equal(restored, HERE);
});

test('after a refused save, Load finds a table under the old paragraph id', async (t) => {
  const p = await ownPage(t);
  p.editor.focusBlock('h1');
  equal(hint(p), null);
  p.s.theirs('Their change');
  p.s.page.section.blocks[0] = TABLE;
  await p.key('Delete');
  await p.s.settle();
  equal(p.editor.getAttribute('draft-unsaved'), 'conflict');
  ok(await p.press(p.byId('load-newer')));
  match(p.question(), /Your unsaved edit will be lost/);
  await p.say('load');
  await p.s.settle();
  deepEqual(p.editor.section.blocks[0], TABLE);
  deepEqual(p.editor.selected, ['h1']);
  equal(hint(p), HERE);
});
