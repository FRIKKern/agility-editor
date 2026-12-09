import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack } from '../history/stack.js';
import { createM1Page } from '../model/m1-page.js';
import { docFields, MAX_DOC_FIELDS, TOO_MANY_FIELDS } from '../model/doc-fields.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyOp } from '../ops/place.js';
import { applyRemoveBlock } from '../ops/remove-block.js';
import { createMockDoc, MockElement, paletteHandles } from '../../test-support/palette-dom.mjs';
import { mount } from './palette-mount.js';

const VERBS = { 'insert-after': applyInsertAfter, 'remove-block': applyRemoveBlock };
const applyAny = (section, op) => (Object.hasOwn(VERBS, op.op) ? VERBS[op.op] : applyOp)(section, op);
const SAVED = [{ name: 'bound-form-group-title-field-1', title: 'Taken', type: 'string' }];

/** The standalone shell's side: a saved draft with a field list, and the list the next save sends. */
function setup({ refuse = false, fields = SAVED } = {}) {
  const doc = createMockDoc();
  const state = { section: createM1Page(), rev: '1', history: createStack({ apply: applyAny }) };
  const shell = { draft: { fields }, sent: /** @type {any[][]} */ ([]), saves: /** @type {any[]} */ ([]) };
  const editor = {
    get section() { return structuredClone(state.section); },
    selected: ['p1'], frame: 'wide', readOnly: false,
    get rev() { return state.rev; },
    apply: (ops, label) => {
      if (refuse) return false;
      state.section = state.history.gesture(state.section, label, ops).section;
      state.rev = String(Number(state.rev) + 1);
      // the shell saves on each applied edit, with the field list it holds at that moment
      shell.saves.push(shell.sent.at(-1));
      return true;
    },
    focusBlock: () => true,
  };
  const ui = mount(/** @type {any} */ ({ doc, editor, nav: new MockElement('nav', doc),
    getDraft: () => shell.draft, setFields: (fields) => shell.sent.push(fields) }));
  return { state, shell, ...paletteHandles(ui) };
}

test('"+ Block → Form group" inserts its blocks and their document fields in one saved step', () => {
  const { state, shell, click, press, status } = setup();
  click();
  press('bound-form-group');
  assert.equal(status.textContent, '');
  const added = state.section.blocks.filter(({ id }) => id.startsWith('bound-form-group-'));
  assert.deepEqual(added.map(({ type }) => type), ['heading', 'paragraph', 'form']);
  const fields = [
    ...SAVED,
    { name: 'bound-form-group-title-field-2', title: 'Form title', type: 'string' },
    { name: 'bound-form-group-instructions-field-1', title: 'Form instructions', type: 'text' },
  ];
  assert.deepEqual(shell.saves, [fields], 'the save the insert starts carries the new fields');
  const bound = added.slice(0, 2).map((block) => /** @type {any} */ (block).binding.field);
  assert.deepEqual(bound, fields.slice(1).map(({ name }) => name), 'names are minted clear of the draft\'s fields');
  assert.deepEqual(docFields(fields, state.section), fields, 'every binding has its field: the save is valid');
  assert.equal(state.history.title('undo'), 'Undo Inserted Bound form group');
});

test('a refused insert takes the new fields back out', () => {
  const { state, shell, click, press, status } = setup({ refuse: true });
  const before = structuredClone(state.section);
  click();
  press('bound-form-group');
  assert.match(status.textContent, /Could not add the block/);
  assert.deepEqual(state.section, before);
  assert.deepEqual(shell.sent.at(-1), SAVED);
});

test('the palette checks the draft field limit before adding a bound form group', () => {
  for (const count of [MAX_DOC_FIELDS - 2, MAX_DOC_FIELDS - 1, MAX_DOC_FIELDS]) {
    const fields = Array.from({ length: count }, (_, i) => ({
      name: `field-${i}`, title: `Field ${i}`, type: 'string',
    }));
    const { state, shell, click, press, status } = setup({ fields });
    const before = structuredClone(state.section);
    click();
    press('bound-form-group');
    if (count === MAX_DOC_FIELDS - 2) {
      assert.equal(status.textContent, '');
      assert.equal(shell.saves[0].length, MAX_DOC_FIELDS);
    } else {
      assert.equal(status.textContent, TOO_MANY_FIELDS);
      assert.deepEqual(state.section, before);
      assert.deepEqual(shell.sent, []);
      assert.deepEqual(shell.saves, []);
    }
  }
});
