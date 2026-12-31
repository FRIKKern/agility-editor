// Agility's own page, with a form that is stored without a list of questions. The panel by itself is in
// src/chrome/form-not-a-list.test.mjs.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOver } from '../src/chrome/words-gone.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const REPLACED = 'You replaced a change. Undo brings it back.';
const NAME = { id: 'q1', type: 'text', prompt: 'Name' }, EMAIL = { id: 'q2', type: 'text', prompt: 'Email' };

/** The form is chosen. @param {any} t @param {unknown} questions */
async function page(t, questions) {
  const [start] = /** @type {any[]} */ (initialPage().sections);
  start.blocks.push({ id: 'f', type: 'form', title: 'Join', submit: 'Send', questions });
  const p = await ownPage(t, start), form = (/** @type {any} */ section) => section.blocks.find(
    (/** @type {any} */ each) => each.id === 'f');
  const choose = async (/** @type {string} */ id) => { p.editor.select([id]); await settled(); };
  await choose('f');
  return { ...p, choose, form: () => form(p.editor.section), kept: () => form(p.s.page.section),
    add: () => p.document.querySelector('ui-button[aria-label="Add question"] [data-slot=button]').click(),
    async into(/** @type {string} */ name, /** @type {string} */ words) {
      const box = p.document.querySelector(`[data-block-type=form] input[name^="${name}"]`);
      box?.focus();
      if (box) await p.type(words);
      return Boolean(box);
    } };
}

for (const questions of ['Name, Email', '', 7, false, { 0: NAME }]) {
  test(`${JSON.stringify(questions)} is stored: a title that waits is asked about, and saved`, async (t) => {
    const p = await page(t, questions);
    p.add();
    equal(await p.into('form-label-', 'Email'), false, 'no box takes words that can’t go in');
    await p.into('form-title', ' us');
    ok(p.asks(), 'leaving the page asks');
    await p.choose('h1');
    await p.s.settle();
    deepEqual([p.kept().title, p.kept().questions, p.asks()], ['Join us', questions, false]);
  });
}

test('null is stored: the first question is saved, and Undo in the bar gives null back', async (t) => {
  const p = await page(t, null);
  p.add();
  await p.into('form-label-', 'Email');
  ok(p.asks());
  await p.choose('h1');
  await p.s.settle();
  deepEqual([p.kept().questions.map((/** @type {any} */ each) => each.prompt), p.asks()], [['Email'], false]);
  await p.pressBar('Undo');
  await p.s.settle();
  equal(p.kept().questions, null);
});

test('null has come in over an older question: the bar says that a change was replaced', async (t) => {
  const p = await page(t, null), set = { questions: [NAME, EMAIL] };
  const patch = /** @type {const} */ ({ op: 'patch-block', id: 'f', set });
  const told = fieldsOver(p.editor, patch, { ...p.form(), questions: [NAME] });
  ok(p.editor.apply(patch, 'Edit form'), 'it goes in');
  told();
  await settled();
  ok(p.line().includes(REPLACED), p.line());
});
