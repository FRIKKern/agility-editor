import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { formPatch } from '../src/core/form-content.js';
import { questionId } from '../src/core/form-questions.js';
import { starterNotes } from '../src/core/starter-words.js';
import { createM1Page } from '../src/model/m1-page.js';
import { open } from '../test-support/held-article.mjs';

function trip(t) {
  const { state, blockIds: [id] } = instantiateTemplate('form-group', {
    section: createM1Page(), schema: { type: 'document', fields: [] }, doc: {},
  });
  const form = state.section.blocks.find(b => b.id === id);
  Object.assign(form, { title: 'Trip', intro: 'Reserve seats.' });
  const { editor, hand, node, canvas } = open(t, 5, { page: state.section });
  const warned = () => starterNotes(editor.section.blocks).map(n => n.blockId);
  function copy(from) {
    const count = editor.section.blocks.length;
    const block = node(from), { left, top } = block.getBoundingClientRect();
    const to = { x: left + 40, y: top + 120 };
    hand.send(block, 'pointerdown', { x: left + 40, y: top + 40 }, { buttons: 1, altKey: true });
    hand.send(canvas, 'pointermove', to, { buttons: 1, altKey: true });
    hand.send(canvas, 'pointerup', to, { altKey: true });
    equal(editor.section.blocks.length, count + 1);
    return editor.selected[0];
  }
  return { editor, id, warned, copy };
}

test('Proof still names the starter on the Alt-drag copy after the original is removed', t => {
  const { editor, id, warned, copy } = trip(t);
  deepEqual(warned(), [id]);
  const next = copy(id);
  equal(editor.apply({ op: 'remove-block', section: editor.section.id, id }, 'Remove form'), true);
  const form = editor.section.blocks.find(b => b.id === next);
  deepEqual(starterNotes([form]).map(n => [n.blockId, n.alone, n.fix]),
    [[next, 'Form “Trip” still has the starter question “Your response”.', 'form-label-0']]);
  const set = formPatch(form, { 'form-label-0': 'How many seats?' });
  equal(editor.apply({ op: 'patch-block', id: next, set }, 'Change question'), true);
  deepEqual(warned(), []);
});

test('Proof follows numbered copies and their copies through Undo and Redo', t => {
  const { editor, id, warned, copy } = trip(t);
  const first = copy(id), second = copy(id), third = copy(second);
  equal(editor.undo(), true);
  deepEqual(warned(), [id, second, first]);
  equal(editor.redo(), true);
  deepEqual(warned(), [id, second, third, first]);

  // The author can use the same words for a new question.
  const questions = [{ id: questionId(third), type: 'text', prompt: 'Your response' }];
  equal(editor.apply({ op: 'patch-block', id: third, set: { questions } }, 'Replace question'), true);
  copy(third);
  deepEqual(warned(), [id, second, first]);
});
