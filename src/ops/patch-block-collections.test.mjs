import { deepEqual, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from './patch-block.js';

const list = { type: 'list', id: 'steps', items: ['One', ' ', 'Two'] };
const form = {
  type: 'form', id: 'rsvp', title: 'RSVP', description: 'Tell us if you can come.',
  questions: [null, { id: 'q1', type: 'single', label: 'Attending?', options: ['Yes', 'No'], value: 'Yes' }],
  submit: { label: 'Send', href: '/rsvp' },
};

function edit(block, set) {
  const section = createM1Page();
  section.blocks.push(block);
  return applyBlockPatch(section, { op: 'patch-block', id: block.id, set });
}

test('list patches validate options and items and can undo removing a legacy blank', () => {
  for (const set of [{ ordered: 1 }, { start: '2' }, { start: 0.5 }, { items: 'One' },
    { items: [''] }, { items: ['\u200b'] }, { items: [true] }, { items: [{ text: 'Test', checked: 1 }] },
    { items: [' ', ' '] }, { task: true }]) {
    throws(() => edit(list, set), { code: set.task ? 'field' : 'value' });
  }
  const set = { ordered: true, start: -2, items: ['Two', { text: 'Three', checked: true }] };
  const { section, inverse } = edit(list, set);
  deepEqual(section.blocks.at(-1), { ...list, ...set });
  const undo = applyBlockPatch(section, inverse);
  deepEqual(undo.section.blocks.at(-1), list);
  deepEqual(applyBlockPatch(undo.section, undo.inverse).section, section);
  deepEqual(edit(list, { items: [] }).section.blocks.at(-1).items, []);
  throws(() => edit({ ...list, binding: { field: 'steps' } }, set), { code: 'binding' });
});

test('a form patch only changes words and rejects writes to a bound intro', () => {
  const changed = { ...form.questions[1], label: 'Joining?', placeholder: '' };
  const submit = { ...form.submit, label: 'Save' };
  const set = { title: '', description: 'New intro', questions: [null, changed], submit };
  const { section, inverse } = edit(form, set);
  deepEqual(section.blocks.at(-1), { ...form, ...set });
  const undo = applyBlockPatch(section, inverse);
  deepEqual(undo.section.blocks.at(-1), form);
  deepEqual(applyBlockPatch(undo.section, undo.inverse).section, section);
  for (const invalid of [{ title: 1 }, { text: null }, { questions: [changed] },
    { questions: [null, { ...changed, placeholder: 1 }] },
    { questions: [null, { ...changed, label: ' ' }] },
    { questions: [null, { ...changed, options: ['Yes'] }] },
    { questions: [null, { ...changed, id: 'different' }] },
    { submit: 'New' }, { submit: { ...submit, href: '/other' } }, { submit: { ...submit, label: ' ' } }]) {
    throws(() => edit(form, invalid), { code: 'value' });
  }
  const bound = { ...form, binding: { field: 'rsvp.intro' } };
  for (const key of ['intro', 'text', 'description'])
    throws(() => edit(bound, { [key]: 'New intro' }), { code: 'binding' });
  deepEqual(edit(bound, { submit }).section.blocks.at(-1), { ...bound, submit });
});
