// A form stored with null as its questions takes a first one. One stored with something else that is no list says so
// in the panel, takes no question, and keeps what is stored. The other cases are in form-questions.test.mjs.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { applyBlockPatch } from '../ops/patch-block.js';
import { createBlockInspector } from './block-inspector.js';
import { theirsLost } from './theirs-lost.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const LINE = 'You can’t add questions to this form. What is stored in their place isn’t a list. It stays as it is.';
const NAME = { id: 'q1', type: 'text', prompt: 'Name' };
/** What isn't a list, and isn't null. */
const OTHERS = ['Name, Email', '', 0, 7, false, true, {}, { 0: NAME, length: 1 }];

/** The panel over a form with this in the place of its questions, and an app that takes an edit at once, or says no as
 * the page does. @param {import('node:test').TestContext} t @param {unknown} questions */
function mount(t, questions) {
  const { window } = new JSDOM('<div id=outside tabindex=-1>Outside</div>'), doc = window.document;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => Reflect.deleteProperty(globalThis, 'DOMParser'));
  /** @type {any} */ let block = { id: 'f', type: 'form', title: 'Join', submit: 'Send', questions };
  const available = new Set(['f', 'g', 'p']);
  /** @type {any[]} */ const undo = [];
  /** @type {boolean[]} whether each step took the place of somebody else's change */ const replaced = [];
  let refused = 0;
  const show = (/** @type {any} */ one = block, readOnly = false) =>
    inspector.sync({ block: one, readOnly }, available, one !== block);
  const apply = (/** @type {any} */ patch) => {
    const { section, inverse } = applyBlockPatch({ id: 's', blocks: [block], layout: [] }, patch);
    [block] = section.blocks;
    show();
    return inverse;
  };
  const inspector = createBlockInspector(doc, {
    onPatch(patch) {
      try { undo.push(apply(patch)); } catch { refused++; return false; }
      return true;
    },
    onReplace: ({ set }, on) => () => {
      replaced.push('questions' in set && theirsLost('questions', on.questions, before.questions, set.questions));
    },
  });
  /** The form before the author's step. @type {any} */ let before = block;
  const { panel } = inspector;
  doc.body.append(panel);
  show();
  const slot = (/** @type {string} */ label) => /** @type {HTMLElement} */ (panel.querySelector(
    `ui-button[aria-label="${label}"] [data-slot=button]`));
  const boxes = (/** @type {string} */ name) => /** @type {HTMLInputElement[]} */ ([...panel.querySelectorAll(
    `[data-block-type=form] input[name^="${name}"]`)]);
  const add = () => slot('Add question'), off = () => add().hasAttribute('data-disabled');
  return {
    show, replaced, inspector, off,
    block: () => block, refused: () => refused,
    /** Somebody else stores this in the place of the questions. @param {unknown} theirs */
    theirs(theirs) { before = block = { ...block, questions: theirs }; show(); },
    other: (/** @type {unknown} */ others) =>
      ({ id: 'g', type: 'form', title: 'Other', submit: 'Go', questions: others }),
    undo() { apply(undo.pop()); },
    rows: () => boxes('form-label-').map(({ value }) => value),
    /** What Add question says when it takes no more, or ''. */
    says() {
      const line = doc.getElementById(add().getAttribute('aria-describedby') ?? '');
      const lines = [...panel.querySelectorAll('p')].filter((each) => each.textContent === LINE);
      equal(lines.length, line ? 1 : 0, 'the line stands once, and only while the button names it');
      return line?.textContent ?? '';
    },
    reached: () => Boolean(add().closest('[focusable-when-disabled]')),
    applyOff: () => slot('Apply').hasAttribute('data-disabled'),
    press(/** @type {string} */ label) { slot(label).click(); },
    type(/** @type {string} */ name, /** @type {string} */ value) {
      const input = /** @type {HTMLInputElement} */ (boxes(name).at(-1));
      input.focus();
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
    },
    enter(/** @type {string} */ name) {
      boxes(name).at(-1)?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    },
  };
}
const prompts = (/** @type {any} */ block) => block.questions.map((/** @type {any} */ each) => each.prompt);

test('null: a first question goes in, Undo gives null back, and the form can still be applied', (t) => {
  const i = mount(t, null);
  deepEqual([i.off(), i.says(), i.reached()], [false, '', false]);
  i.press('Add question');
  i.type('form-title', 'Join us');
  i.type('form-label-', 'Name');
  i.press('Apply');
  deepEqual([prompts(i.block()), i.block().title, i.rows(), i.refused()], [['Name'], 'Join us', ['Name'], 0]);
  i.undo();
  deepEqual([i.block().questions, i.rows(), i.applyOff()], [null, [], true]);
  i.type('form-title', 'Come');
  i.press('Apply');
  deepEqual([i.block().title, i.block().questions], ['Come', null]);
  i.press('Add question');
  i.type('form-label-', 'Email');
  i.press('Apply');
  deepEqual([prompts(i.block()), i.refused()], [['Email'], 0]);
});

test('null comes in while the author writes a question: it goes in', (t) => {
  const i = mount(t, []);
  i.press('Add question');
  i.type('form-label-', 'Email');
  i.theirs(null);
  deepEqual([i.rows(), i.off(), i.says(), i.applyOff()], [['Email'], false, '', false]);
  i.press('Apply');
  deepEqual([prompts(i.block()), i.refused()], [['Email'], 0]);
});

test('null comes in over an older question: both go in, and it is told that a change was replaced', (t) => {
  const i = mount(t, [NAME]);
  i.press('Add question');
  i.type('form-label-', 'Email');
  i.theirs(null);
  i.press('Apply');
  deepEqual([prompts(i.block()), i.refused(), i.replaced], [['Name', 'Email'], 0, [true]]);
  i.undo();
  equal(i.block().questions, null);
});

for (const questions of OTHERS) test(`${JSON.stringify(questions)}: no question can be added, and it says why`, (t) => {
  const i = mount(t, questions);
  deepEqual([i.off(), i.says(), i.reached(), i.rows()], [true, LINE, true, []]);
  i.press('Add question');
  deepEqual([i.rows(), i.inspector.unfinished()], [[], null]);
  i.type('form-title', 'Join us');
  ok(i.inspector.unfinished(), 'the title waits');
  i.press('Apply');
  deepEqual(i.block(), { id: 'f', type: 'form', title: 'Join us', submit: 'Send', questions });
  i.type('form-title', 'Come');
  i.show({ id: 'p', type: 'paragraph', text: 'Elsewhere' });
  deepEqual([i.block().title, i.block().questions, i.refused()], ['Come', questions, 0], 'and by leaving the block');
});

for (const questions of OTHERS) test(`${JSON.stringify(questions)} comes in while a question is written`, (t) => {
  const i = mount(t, []);
  i.press('Add question');
  i.type('form-label-', 'Email');
  i.theirs(questions);
  deepEqual([i.rows(), i.off(), i.says()], [['Email'], true, LINE]);
  i.enter('form-label-');
  i.enter('form-placeholder-');
  i.press('Add question');
  deepEqual([i.rows(), i.block().questions], [['Email'], questions], 'no row more, and nothing is replaced');
  ok(i.inspector.unfinished(), 'the words are named as not in the page');
  i.show({ id: 'p', type: 'paragraph', text: 'Elsewhere' });
  i.show();
  deepEqual([i.rows(), i.off(), i.says()], [['Email'], true, LINE], 'they are there when the author comes back');
  i.type('form-label-', '');
  i.type('form-title', 'Join us');
  i.press('Apply');
  deepEqual([i.block().title, i.block().questions], ['Join us', questions]);
});

test('the line goes with another form, and when a list is stored', (t) => {
  const i = mount(t, 'Name, Email');
  for (const good of [[NAME], [], null, undefined]) {
    i.show(i.other(good));
    deepEqual([i.off(), i.says(), i.reached()], [false, '', false], JSON.stringify(good));
    i.show(i.other(7));
    deepEqual([i.off(), i.says(), i.reached()], [true, LINE, true], 'the same form');
    i.show();
    deepEqual([i.off(), i.says(), i.reached()], [true, LINE, true]);
  }
  i.theirs([NAME]);
  deepEqual([i.off(), i.says(), i.reached(), i.rows()], [false, '', false, ['Name']]);
  i.press('Add question');
  deepEqual(i.rows(), ['Name', '']);
});

test('a page locked and opened again: null takes a question again, a string does not', (t) => {
  const i = mount(t, null);
  i.show(undefined, true);
  deepEqual([i.off(), i.says(), i.reached()], [true, '', false]);
  i.show();
  deepEqual([i.off(), i.says()], [false, '']);
  i.theirs('Name');
  i.show(undefined, true);
  deepEqual([i.off(), i.says(), i.reached()], [true, LINE, false], 'as other buttons there: no stop by key');
  i.show();
  deepEqual([i.off(), i.says(), i.reached()], [true, LINE, true]);
});

test('Enter opens the next row as before when a list is stored', (t) => {
  const i = mount(t, [NAME]);
  i.type('form-label-', 'Full name');
  i.enter('form-label-');
  deepEqual([prompts(i.block()), i.rows()], [['Full name'], ['Full name', '']]);
});
