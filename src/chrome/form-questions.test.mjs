// A form's questions in the inspector: what list-inspector-apply.test.mjs holds for a list's items, held for them, and
// what is a question's own. Over an app that takes an edit at once, slowly or not at all.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { applyBlockPatch } from '../ops/patch-block.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const MEAL = { id: 'q1', type: 'single', prompt: 'Meal', options: ['Fish'], placeholder: 'Choose' };
const NAME = { id: 'q2', type: 'text', prompt: 'Name' }, EMAIL = { id: 'q3', type: 'text', prompt: 'Email' };
const LAST = 'A form keeps at least one question.';

/** @param {import('node:test').TestContext} t @param {any[] | undefined} questions
 * @param {'at once' | 'slow' | 'refuses'} [app] */
function mount(t, questions, app = 'at once') {
  const { window } = new JSDOM('<div id=outside tabindex=-1>Outside</div>'), doc = window.document;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => Reflect.deleteProperty(globalThis, 'DOMParser'));
  /** @type {any} */
  let block = { id: 'f', type: 'form', title: 'Join', submit: 'Send', ...questions && { questions } };
  const other = { id: 'p', type: 'paragraph', text: 'Elsewhere' }, available = new Set(['f', 'p']);
  /** @type {any[]} */ const undo = [];
  /** @type {any[]} */ const waiting = [];
  const show = () => inspector.sync({ block }, available, false);
  const apply = (/** @type {any} */ patch) => {
    const { section, inverse } = applyBlockPatch({ id: 's', blocks: [block], layout: [] }, patch);
    [block] = section.blocks;
    show();
    return inverse;
  };
  const inspector = createBlockInspector(doc, { onPatch(patch) {
    if (app === 'refuses') return false;
    if (app === 'slow') waiting.push(patch);
    else undo.push(apply(patch));
    return true;
  } });
  const { panel } = inspector;
  doc.body.append(panel);
  inspector.sync({ block }, available);
  const slot = (/** @type {string} */ label) => /** @type {HTMLElement} */ (panel.querySelector(
    `ui-button[aria-label="${label}"] [data-slot=button]`));
  const box = (/** @type {string} */ label) => /** @type {HTMLInputElement} */ (panel.querySelector(
    `[data-block-type=form] input[aria-label="${label}"]`));
  return {
    panel, slot, box, show,
    questions: () => block.questions, prompts: () => block.questions.map((/** @type {any} */ each) => each?.prompt),
    rows: () => [...panel.querySelectorAll('[name^=form-label-]')].map((each) => each.getAttribute('aria-label')),
    shown: () => [...panel.querySelectorAll('[name^=form-label-]')].map((each) =>
      /** @type {HTMLInputElement} */ (each).value),
    steps: () => undo.length, waiting,
    /** The slow app takes the oldest edit, or says no to it. @param {boolean} takes */
    answer(takes) {
      const patch = waiting.shift();
      if (takes) apply(patch);
    },
    undo() { apply(undo.pop()); },
    at: () => doc.activeElement?.closest('[aria-label]')?.getAttribute('aria-label'),
    note: () => panel.querySelector('[data-slot=agility-form-note]')?.textContent,
    status: () => panel.querySelector('[data-slot=agility-block-errors]')?.textContent ?? '',
    disabled: () => slot('Apply').hasAttribute('data-disabled'),
    leaveBlock: () => inspector.sync({ block: other }, available),
    leavePanel: () => doc.getElementById('outside')?.focus(),
    type(/** @type {string} */ label, /** @type {string} */ value) {
      const input = box(label);
      input.focus();
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
      return input;
    },
    enter: (/** @type {string} */ label) => box(label).dispatchEvent(new window.KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true, cancelable: true })),
    /** A press with the mouse, which takes focus from the box before the click. @param {string} label */
    press(label) {
      for (const each of panel.querySelectorAll('[data-slot=button]')) each.setAttribute('tabindex', '0');
      const button = slot(label), send = (/** @type {string} */ name) =>
        button.dispatchEvent(new window.MouseEvent(name, { bubbles: true, cancelable: true }));
      send('pointerdown');
      if (send('mousedown')) button.focus();
      send('click');
    },
  };
}

test('leaving an edited question for Move down applies it and keeps the row; the move waits', (t) => {
  const i = mount(t, [NAME, EMAIL, MEAL]);
  const input = i.type('Question 1', ' Full\u202e name ');
  i.slot('Move down question 1').setAttribute('tabindex', '0');
  i.slot('Move down question 1').focus();
  deepEqual(i.prompts(), ['Full name', 'Email', 'Meal'], 'Tab to Move down applies the edit');
  equal(i.at(), 'Move down question 1');
  ok(i.box('Question 1') === input, 'the row was kept, not redrawn');
  equal(i.disabled(), true);
  i.press('Move down question 1');
  deepEqual([i.at(), i.disabled(), i.prompts()], ['Move down question 2', false, ['Full name', 'Email', 'Meal']]);
  i.leavePanel();
  deepEqual([i.prompts(), i.steps()], [['Email', 'Full name', 'Meal'], 2], 'leaving the inspector applies the move');
});

test('Enter applies, then opens the next question; Enter on that blank one drops it', (t) => {
  const i = mount(t, [NAME, EMAIL]);
  i.type('Question 2', 'Your email');
  i.enter('Question 2');
  deepEqual([i.prompts(), i.at(), i.disabled()], [['Name', 'Your email'], 'Blank question 1', true]);
  equal(i.note(), 'Blank question 1 is empty, so it will be dropped when the form is applied.');
  i.slot('Add question').setAttribute('tabindex', '0');
  i.enter('Blank question 1');
  deepEqual([i.rows(), i.at(), i.note(), i.steps()],
    [['Question 1', 'Question 2'], 'Add question', 'Removed the blank question.', 1]);
  i.press('Add question');
  i.press('Add question');
  i.type('Question 2', 'Email address');
  match(i.note() ?? '', /^2 blank questions are empty, so they will be dropped/);
  i.leavePanel();
  deepEqual([i.prompts(), i.rows()], [['Name', 'Email address'], ['Question 1', 'Question 2']]);
  equal(i.note(), 'Dropped 2 blank questions when the form was applied.');
});

test('added, moved and removed in the panel: one Apply is one step, and one Undo takes it all back', (t) => {
  const i = mount(t, [MEAL, NAME]);
  i.press('Add question');
  equal(i.at(), 'Blank question 1');
  i.type('Blank question 1', 'Email');
  equal(i.at(), 'Question 3');
  i.press('Move up question 3');
  equal(i.steps(), 1, 'as in a list, a press from a box applies what was written with the move');
  i.press('Move up question 2');
  i.press('Remove question 3');
  deepEqual([i.shown(), i.prompts()], [['Email', 'Meal'], ['Meal', 'Email', 'Name']], 'the page waits');
  i.press('Apply');
  deepEqual([i.prompts(), i.steps(), i.questions()[1]], [['Email', 'Meal'], 2, MEAL]);
  i.undo();
  deepEqual([i.prompts(), i.shown()], [['Meal', 'Email', 'Name'], ['Meal', 'Email', 'Name']]);
  i.undo();
  deepEqual(i.questions(), [MEAL, NAME], 'with its choices and its example');
});

test('an app that refuses: the panel keeps what the author did, and names it when they leave', (t) => {
  const i = mount(t, [NAME, EMAIL], 'refuses');
  i.press('Add question');
  i.type('Question 2', 'Changed');
  i.press('Move up question 2');
  i.press('Remove question 2');
  deepEqual([i.shown(), i.prompts(), i.disabled()], [['Changed', ''], ['Name', 'Email'], false]);
  i.show();
  deepEqual(i.shown(), ['Changed', ''], 'also when the block comes again');
  i.leaveBlock();
  match(i.status(), /^Your edit to Question 1 on “.+” wasn’t applied\. The editor could not apply the change\./);
});

test('a slow app: two presses in a row are both kept, and its answer moves nothing', (t) => {
  const i = mount(t, [MEAL, NAME, EMAIL], 'slow');
  i.press('Move up question 3');
  i.press('Move up question 2');
  deepEqual([i.shown(), i.at(), i.waiting.length], [['Email', 'Meal', 'Name'], 'Move down question 1', 0]);
  i.leavePanel();
  equal(i.waiting.length, 1);
  const box = i.box('Question 1');
  i.answer(true);
  deepEqual([i.prompts(), i.shown(), i.disabled()], [['Email', 'Meal', 'Name'], ['Email', 'Meal', 'Name'], true]);
  ok(i.box('Question 1') === box, 'the row was kept');
  i.press('Remove question 2');
  i.leavePanel();
  i.answer(false);
  deepEqual([i.shown(), i.prompts(), i.disabled()], [['Email', 'Name'], ['Email', 'Meal', 'Name'], false],
    'after a no, it can be applied again');
});

test('another box that must be mended doesn’t hold the rows', (t) => {
  const i = mount(t, [NAME, EMAIL]);
  i.type('Submit label', '');
  i.press('Add question');
  i.press('Remove blank question 1');
  i.type('Question 2', 'Your email');
  i.press('Move up question 2');
  deepEqual([i.shown(), i.prompts(), i.disabled()], [['Your email', 'Name'], ['Name', 'Email'], true]);
  i.type('Submit label', 'Send it');
  i.press('Apply');
  deepEqual([i.prompts(), i.steps()], [['Your email', 'Name'], 1]);
});

test('the last question stays, and says why under its button', (t) => {
  const i = mount(t, [MEAL]), remove = () => i.slot('Remove question 1');
  const why = () => {
    const id = remove().getAttribute('aria-describedby');
    return id ? i.panel.querySelector(`[id="${id}"]`)?.textContent : undefined;
  };
  const held = () => [remove().hasAttribute('data-disabled'), Boolean(remove().closest('[focusable-when-disabled]')),
    why()];
  deepEqual(held(), [true, true, LAST]);
  i.press('Remove question 1');
  deepEqual(i.rows(), ['Question 1']);
  i.press('Add question');
  deepEqual(held(), [true, true, LAST], 'a blank one is none');
  i.type('Blank question 1 example', 'you@example.org');
  deepEqual(held(), [true, true, LAST], 'nor is an example alone');
  match(i.panel.textContent ?? '', /Question 2 cannot be empty\./);
  i.press('Remove question 2');
  deepEqual([i.rows(), i.disabled(), i.steps()], [['Question 1'], true, 0], 'which goes as a new item does');
  i.press('Add question');
  i.type('Blank question 1', 'Name');
  deepEqual([held(), i.panel.textContent?.includes(LAST)], [[false, false, undefined], false]);
});

test('a stored question that is emptied needs words, or is taken out as it is stored', (t) => {
  const i = mount(t, [NAME, MEAL]);
  i.type('Question 2', '');
  match(i.panel.textContent ?? '', /Question 2 cannot be empty\./);
  equal(i.disabled(), true);
  i.press('Remove question 2');
  i.press('Apply');
  deepEqual(i.questions(), [NAME]);
  i.undo();
  deepEqual(i.questions(), [NAME, MEAL]);
});

test('a new question never gets the id of one that was taken out, and has a name before it takes focus', (t) => {
  const i = mount(t, [NAME, MEAL]), seen = new Set([NAME.id, MEAL.id]);
  /** @type {(string | null | undefined)[]} */ const names = [];
  i.panel.addEventListener('focusin', ({ target }) => {
    if (/** @type {Element} */ (target).matches('[name=form-label-new]')) names.push(i.at());
  });
  for (let n = 0; n < 5; n += 1) {
    i.press('Remove question 1');
    i.press('Add question');
    i.type('Blank question 1', `New ${n}`);
    i.press('Apply');
    const { id, ...rest } = i.questions().at(-1);
    match(id, /^f-question-[a-z\d]{10,}$/);
    ok(!seen.has(id), `${id} is new`);
    seen.add(id);
    deepEqual(rest, { type: 'text', prompt: `New ${n}` });
  }
  ok(names.length >= 5 && names.every((name) => /^(Blank q|Q)uestion/.test(name ?? '')), names.join());
});

test('a form that has none gets its first, and what is no question keeps its place', (t) => {
  const i = mount(t, undefined);
  i.press('Add question');
  i.type('Blank question 1', 'Name');
  i.press('Apply');
  deepEqual(i.prompts(), ['Name']);
  const j = mount(t, [null, MEAL, 'old', NAME]);
  j.press('Move down question 1');
  j.press('Apply');
  deepEqual(j.questions(), [null, NAME, 'old', MEAL]);
});
