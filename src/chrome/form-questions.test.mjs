// A form's questions in the inspector: added, moved and removed as a list's items are, each step one patch.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { applyBlockPatch } from '../ops/patch-block.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const MEAL = { id: 'q1', type: 'single', prompt: 'Meal', options: ['Fish'], placeholder: 'Choose' };
const FORM = { id: 'f', type: 'form', title: 'Join', questions: [MEAL], submit: 'Send' };

/** The inspector over a page that takes its patches, as the editor's does. */
function mount(t, block = FORM) {
  const { window } = new JSDOM(''), doc = window.document;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => Reflect.deleteProperty(globalThis, 'DOMParser'));
  /** @type {any} */ let section = { id: 's', blocks: [block], layout: [] };
  /** @type {any[]} */ const undo = [];
  const show = () => sync({ block: section.blocks[0] });
  let held = false;
  const { panel, sync } = createBlockInspector(doc, { onPatch(patch) {
    if (held) return false;
    const { section: next, inverse } = applyBlockPatch(section, patch);
    undo.push(inverse);
    section = next;
    show();
  } });
  doc.body.append(panel);
  show();
  const slot = (label) => /** @type {HTMLElement} */ (panel.querySelector(
    `ui-button[aria-label="${label}"] [data-slot=button]`));
  const box = (label) => /** @type {HTMLInputElement} */ (panel.querySelector(
    `[data-block-type=form] [aria-label="${label}"]:is(input,textarea)`));
  const at = () => doc.activeElement?.getAttribute('aria-label');
  return { box, slot, at, panel, steps: () => undo.length, questions: () => section.blocks[0].questions,
    names: () => [...panel.querySelectorAll('[data-block-type=form] input')].map((each) =>
      each.getAttribute('aria-label')),
    edit(label, value) {
      box(label).focus();
      box(label).value = value;
      box(label).dispatchEvent(new window.Event('input', { bubbles: true }));
    },
    press(label) {
      const button = slot(label);
      for (const each of panel.querySelectorAll('ui-button [data-slot=button]')) each.setAttribute('tabindex', '0');
      button.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
      button.focus();
      button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    },
    /** The page takes nothing, as while another is being loaded. @param {boolean} on */
    hold(on) { held = on; },
    /** The block comes again, unchanged. */ show,
    enter: (label) => box(label).dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true, cancelable: true })),
    undo() {
      section = applyBlockPatch(section, undo.pop()).section;
      show();
    } };
}
const NAME = { id: 'f-response', type: 'text', prompt: 'Your name' };
/** Questions without the ids that were made for them, which are checked by themselves. */
const plain = (questions) => questions.map(({ id, ...rest }) => {
  if (!/^f-question-[a-z\d]{10,}$/.test(id)) return { id, ...rest };
  return rest;
});
const { id: _id, ...ASKED } = NAME, EMAIL = { type: 'text', prompt: 'Your email' };

test('an added question is blank until it has words, and then it is one step', (t) => {
  const i = mount(t);
  i.press('Add question');
  deepEqual([i.at(), i.steps()], ['Blank question 1', 0]);
  match(i.panel.textContent, /A blank question isn’t in the form\./);
  i.edit('Blank question 1', ' Your\u202e name ');
  equal(i.at(), 'Question 2', 'the box is the same, with its place in the form');
  i.enter('Question 2');
  deepEqual([plain(i.questions()), i.steps()], [[MEAL, ASKED], 1]);
  equal(i.at(), 'Blank question 1', 'Enter opens the next one');
  i.edit('Blank question 1', 'Your email');
  i.edit('Question 3 example', 'you@example.org');
  deepEqual(plain(i.questions()).at(-1), EMAIL, 'leaving a box applies it');
  const [, , { id }] = i.questions();
  i.press('Apply');
  deepEqual(i.questions().at(-1), { id, ...EMAIL, placeholder: 'you@example.org' }, 'and keeps its id');
  i.press('Add question');
  i.enter('Blank question 1');
  deepEqual([i.names().filter((name) => name.startsWith('Blank')), i.at(), i.questions().length],
    [[], 'Question 3', 3], 'Enter on a blank one takes it away');
});

test('each move and each removal is one Undo, with focus where the author can go on', (t) => {
  const email = { ...NAME, id: 'e', prompt: 'Your email' }, block = { ...FORM, questions: [MEAL, NAME, email] };
  const i = mount(t, block);
  i.press('Move up question 3');
  deepEqual([i.questions(), i.steps(), i.at()], [[MEAL, email, NAME], 1, 'Move up question 2']);
  i.press('Move up question 2');
  deepEqual([i.questions(), i.steps(), i.at()], [[email, MEAL, NAME], 2, 'Move down question 1']);
  i.press('Remove question 2');
  deepEqual([i.questions(), i.steps(), i.at()], [[email, NAME], 3, 'Question 2']);
  i.undo();
  deepEqual(i.questions(), [email, MEAL, NAME], 'with its choices and its example');
  equal(i.box('Question 2').value, 'Meal');
  i.undo();
  i.undo();
  deepEqual(i.questions(), block.questions);
});

test('words not applied yet are a step before the removal, so Undo brings them back', (t) => {
  const i = mount(t, { ...FORM, questions: [MEAL, NAME] });
  i.edit('Question 2', 'Your full name');
  i.press('Remove question 2');
  deepEqual([i.questions(), i.steps()], [[MEAL], 2]);
  i.undo();
  deepEqual(i.questions(), [MEAL, { ...NAME, prompt: 'Your full name' }]);
});

test('when the words before it can’t be applied, nothing is moved or taken out, and they stay in their box', (t) => {
  /** @typedef {(i: ReturnType<typeof mount>) => void} Act */
  for (const [name, stop, go] of /** @type {[string, Act, Act][]} */ ([
    ['a box that must be mended', (i) => i.edit('Submit label', ''), (i) => i.edit('Submit label', 'Send it')],
    ['a page that takes nothing now', (i) => i.hold(true), (i) => i.hold(false)]])) {
    const i = mount(t, { ...FORM, questions: [MEAL, NAME] });
    stop(i);
    i.edit('Question 2', 'Your full name');
    for (const button of ['Remove question 2', 'Move up question 2']) {
      i.press(button);
      deepEqual([i.box('Question 2').value, i.questions(), i.steps()], ['Your full name', [MEAL, NAME], 0], name);
      match(i.panel.textContent, /Not done: the page couldn’t take it yet\. Your words are still here\./);
      equal(i.at(), button, 'focus stays on the button');
    }
    i.show();
    equal(i.box('Question 2').value, 'Your full name', 'also when the block comes again');
    go(i);
    i.press('Remove question 2');
    deepEqual(i.questions(), [MEAL], name);
    i.undo();
    deepEqual(i.questions(), [MEAL, { ...NAME, prompt: 'Your full name' }], name);
  }
});

test('a removal that the page refuses is not shown as done, and an emptied question can be taken out', (t) => {
  const i = mount(t, { ...FORM, questions: [MEAL, NAME] });
  i.hold(true);
  i.press('Remove question 2');
  deepEqual([i.box('Question 2').value, i.at()], ['Your name', 'Remove question 2']);
  i.hold(false);
  i.edit('Question 2', '');
  i.press('Remove question 2');
  deepEqual([i.questions(), i.steps()], [[MEAL], 1]);
  i.undo();
  deepEqual(i.questions(), [MEAL, NAME], 'as it was in the page');
});

test('Enter on a question that must be mended stays there', (t) => {
  const i = mount(t);
  i.edit('Question 1', '');
  i.enter('Question 1');
  deepEqual([i.at(), i.names().some((name) => name.startsWith('Blank'))], ['Question 1', false]);
  match(i.panel.textContent, /Question 1 cannot be empty\./);
});

test('a new question never gets the id of one that was taken out', (t) => {
  const i = mount(t, { ...FORM, questions: [NAME, MEAL] }), seen = new Set([NAME.id, MEAL.id]);
  for (let n = 0; n < 5; n += 1) {
    i.press('Remove question 1');
    i.press('Add question');
    i.edit('Blank question 1', `New ${n}`);
    i.press('Apply');
    const { id } = i.questions().at(-1);
    ok(!seen.has(id), `${id} is new`);
    seen.add(id);
  }
});

test('the last question stays, and says why beside its button', (t) => {
  const i = mount(t), remove = () => i.slot('Remove question 1'), LAST = 'A form keeps at least one question.';
  const why = () => i.panel.querySelector(`#${remove().getAttribute('aria-describedby')}`)?.textContent;
  const held = () => [remove().hasAttribute('data-disabled'),
    remove().closest('ui-button')?.hasAttribute('focusable-when-disabled'), i.panel.textContent?.includes(LAST)];
  deepEqual([held(), why()], [[true, true, true], LAST]);
  i.press('Remove question 1');
  deepEqual([i.questions(), i.steps()], [[MEAL], 0]);
  i.press('Add question');
  deepEqual(held(), [true, true, true], 'a blank one is none');
  i.edit('Blank question 1 example', 'you@example.org');
  deepEqual(held(), [true, true, true], 'and nor is an example alone');
  i.edit('Question 2', 'Your name');
  deepEqual([held(), remove().hasAttribute('aria-describedby')], [[false, false, false], false]);
});

test('a new question has its name before it takes focus', (t) => {
  const i = mount(t);
  let name = '';
  i.panel.addEventListener('focusin', ({ target }) => {
    if (/** @type {Element} */ (target).matches('input')) name = `${i.at()}`;
  });
  i.press('Add question');
  equal(name, 'Blank question 1');
});

test('an example without a question is marked, and other words of the form leave the questions alone', (t) => {
  const i = mount(t);
  i.press('Add question');
  i.edit('Blank question 1 example', 'you@example.org');
  match(i.panel.textContent, /Question 2 cannot be empty\./);
  equal(i.slot('Apply').hasAttribute('data-disabled'), true);
  i.edit('Question 2', 'Your email');
  const box = i.box('Question 2');
  i.edit('Title', 'Come along');
  i.press('Apply');
  ok(i.box('Question 2') === box, 'the same box');
  deepEqual(i.questions().map(({ prompt }) => prompt), ['Meal', 'Your email']);
});

test('a form that has none gets its first, and what is no question stays', (t) => {
  const { questions: _, ...none } = FORM, i = mount(t, none);
  i.press('Add question');
  i.edit('Blank question 1', 'Your name');
  i.press('Apply');
  deepEqual(plain(i.questions()), [ASKED]);
  const j = mount(t, { ...FORM, questions: [null, MEAL, 'old', NAME] });
  j.press('Move down question 1');
  deepEqual(j.questions(), [null, NAME, 'old', MEAL]);
});
