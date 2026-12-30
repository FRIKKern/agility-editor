import { deepEqual, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch, decodeHistoryOp, encodeHistoryOp } from './patch-block.js';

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

test('list patches keep existing nested content and item metadata across edits and moves', () => {
  const children = [{ type: 'list', items: ['Nested'] }];
  const rich = [{ text: 'Marked', marks: ['strong'] }];
  const item = { content: 'Two', children, id: 'legacy', checked: 'yes' };
  const block = { ...list, items: ['One', item, rich, { text: 'Keep\tspaces' }] };
  const edited = { ...item, content: 'Edited', checked: false };
  const items = [{ text: rich, checked: true }, edited, block.items[3], 'New'];
  const { section, inverse } = edit(block, { items });
  deepEqual(section.blocks.at(-1).items, items);
  deepEqual(applyBlockPatch(section, inverse).section.blocks.at(-1), block);
  for (const invalid of [[{ text: 'New', children: [] }], [{ ...edited, children: [{ type: 'list', items: ['New'] }] }],
    [{ ...edited, extra: true }], [{ ...edited, id: 'new' }], [edited, { ...edited, content: 'Duplicate' }],
    [{ text: 'No\u202eoverride' }], ['One\u0000Two'], [{ content: 'No\nline break' }], [[{ text: 'New rich text' }]]]) {
    throws(() => edit(block, { items: invalid }), { code: 'value' });
  }
});

test('a question label can be dropped only with another visible alias', () => {
  const question = form.questions[1];
  const { label, ...rest } = question;
  const aliased = { ...form, questions: [null, { ...question, prompt: 'Will you attend?' }] };
  const questions = [null, { ...rest, prompt: 'Will you attend?' }];
  const { section, inverse } = edit(aliased, { questions });
  deepEqual(section.blocks.at(-1).questions, questions);
  deepEqual(applyBlockPatch(section, inverse).section.blocks.at(-1), aliased);
  throws(() => edit(form, { questions: [null, rest] }), { code: 'value' });
  throws(() => edit(form, { questions: [null, { ...rest, prompt: '\u202e' }] }), { code: 'value' });
  throws(() => edit(form, { submit: { href: form.submit.href } }), { code: 'value' });
  const legacy = { ...form, questions: [null, rest] };
  deepEqual(edit(legacy, { questions: [null, { ...rest, placeholder: 'Choose' }] })
    .section.blocks.at(-1).questions[1], { ...rest, placeholder: 'Choose' });
});

test('reordered edits with the same sublists keep distinct sources for legacy words', () => {
  const children = [{ type: 'list', items: ['Nested'] }];
  const legacy = { text: 'One\tpoint', children };
  const other = { text: 'Second', children };
  const block = { ...list, items: [legacy, other] };
  const items = [{ ...other, text: 'Changed' }, { ...legacy, checked: true }];
  deepEqual(edit(block, { items }).section.blocks.at(-1).items, items);
});

test('a form’s questions are moved, taken out and added in one patch each, and Undo brings each back', () => {
  const [, meal] = form.questions, name = { id: 'q0', type: 'text', prompt: 'Your name' };
  const block = { ...form, questions: ['kept', name, meal, null] };
  const email = { id: 'rsvp-response', type: 'text', prompt: 'Your email', placeholder: 'you@example.org' };
  for (const questions of [['kept', meal, name, null], ['kept', name, null], ['kept', meal, null],
    ['kept', name, email, meal, null], ['kept', { ...meal, label: 'Joining?' }, email, null], ['kept', email, null]]) {
    const { section, inverse } = edit(block, { questions });
    deepEqual(section.blocks.at(-1), { ...block, questions });
    const undo = applyBlockPatch(section, inverse);
    deepEqual(undo.section.blocks.at(-1), block, 'an older question with all it holds');
    deepEqual(applyBlockPatch(undo.section, undo.inverse).section, section);
  }
  const { questions: _, ...none } = form;
  const first = edit(none, { questions: [email] });
  deepEqual(applyBlockPatch(first.section, first.inverse).section.blocks.at(-1), none);
});

test('a form keeps a question, and takes no other new ones than text questions with an id of their own', () => {
  const [, meal] = form.questions, email = { id: 'new', type: 'text', prompt: 'Your email' };
  const { questions: _, ...none } = form;
  throws(() => edit(none, { questions: [] }), { code: 'value' });
  for (const questions of [[null], [], [meal, email], [null, meal, meal], [null, meal, { ...email, id: 'q1' }],
    [null, meal, email, email], [null, meal, { ...email, type: 'single' }], [null, meal, { ...email, options: ['A'] }],
    [null, meal, { ...email, id: ' ' }], [null, meal, { ...email, prompt: '\u200b' }],
    [null, meal, { ...email, placeholder: 1 }], [null, meal, { type: 'text', prompt: 'No id' }],
    [null, meal, 'Words']]) {
    throws(() => edit(form, { questions }), { code: 'value' }, JSON.stringify(questions));
  }
});

test('a form stored with null as its questions takes a first one, and Undo gives null back', () => {
  const email = { id: 'new', type: 'text', prompt: 'Your email' }, none = { ...form, questions: null };
  const { section, inverse } = edit(none, { questions: [email] });
  deepEqual(section.blocks.at(-1), { ...form, questions: [email] });
  const stored = (/** @type {any} */ op) => decodeHistoryOp(JSON.parse(JSON.stringify(encodeHistoryOp(op))));
  for (const by of [(/** @type {any} */ op) => op, stored]) {
    const undo = applyBlockPatch(section, by(inverse));
    deepEqual(undo.section.blocks.at(-1), none, 'null, and not without the key');
    deepEqual(applyBlockPatch(undo.section, by(undo.inverse)).section, section, 'Redo');
  }
  deepEqual(edit(none, { title: 'Join us' }).section.blocks.at(-1), { ...none, title: 'Join us' });
  for (const questions of [[], [null], null, 'Name', [email, email]])
    throws(() => edit(none, { questions }), { code: 'value' }, JSON.stringify(questions));
});

test('what is stored in the place of a form’s questions and is no list is not replaced', () => {
  const email = { id: 'new', type: 'text', prompt: 'Your email' };
  for (const questions of ['Name, Email', '', 0, 7, false, true, {}, { 0: email, length: 1 }]) {
    const block = { ...form, questions };
    throws(() => edit(block, { questions: [email] }), { code: 'value' }, JSON.stringify(questions));
    deepEqual(edit(block, { title: 'Join us' }).section.blocks.at(-1), { ...block, title: 'Join us' });
  }
  for (const questions of [null, 'Name'])
    throws(() => edit(form, { questions }), { code: 'value' }, JSON.stringify(questions));
});
