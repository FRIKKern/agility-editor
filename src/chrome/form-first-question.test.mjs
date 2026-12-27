// A form stored without `questions` gets its first one in the inspector, and Undo takes the key away again. The rows
// follow what is stored, and the form can still be applied. The other cases are in form-questions.test.mjs.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { applyBlockPatch } from '../ops/patch-block.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** The panel over a form without the key, and an app that takes an edit at once. The first question is applied.
 * @param {import('node:test').TestContext} t */
function mount(t) {
  const { window } = new JSDOM('<div id=outside tabindex=-1>Outside</div>'), doc = window.document;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => Reflect.deleteProperty(globalThis, 'DOMParser'));
  /** @type {any} */ let block = { id: 'f', type: 'form', title: 'Join', submit: 'Send' };
  /** @type {any[]} */ const undo = [];
  const apply = (/** @type {any} */ patch) => {
    const { section, inverse } = applyBlockPatch({ id: 's', blocks: [block], layout: [] }, patch);
    [block] = section.blocks;
    inspector.sync({ block }, new Set(['f']), false);
    return inverse;
  };
  const inspector = createBlockInspector(doc, { onPatch(patch) {
    undo.push(apply(patch));
    return true;
  } });
  const { panel } = inspector;
  doc.body.append(panel);
  inspector.sync({ block }, new Set(['f']));
  const slot = (/** @type {string} */ label) => /** @type {HTMLElement} */ (panel.querySelector(
    `ui-button[aria-label="${label}"] [data-slot=button]`));
  const box = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (panel.querySelector(
    `[data-block-type=form] input[name^="${name}"]`));
  const form = {
    block: () => block,
    undo() { apply(undo.pop()); },
    rows: () => [...panel.querySelectorAll('[name^=form-label-]')].map((each) =>
      /** @type {HTMLInputElement} */ (each).value),
    disabled: () => slot('Apply').hasAttribute('data-disabled'),
    press(/** @type {string} */ label) { slot(label).click(); },
    type(/** @type {string} */ name, /** @type {string} */ value) {
      const input = box(name);
      input.focus();
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
    },
    focus(/** @type {string} */ name) { box(name).focus(); },
    leavePanel: () => doc.getElementById('outside')?.focus(),
    /** The panel looks at its rows in a turn of its own, after a box is left. */
    turn: () => new Promise((resolve) => { setTimeout(resolve); }),
  };
  form.press('Add question');
  form.type('form-label-', 'Name');
  form.press('Apply');
  deepEqual(block.questions.map((/** @type {any} */ each) => each.prompt), ['Name']);
  return form;
}

test('Undo of the first question takes its row away, and a new title can be applied', (t) => {
  const i = mount(t);
  i.undo();
  deepEqual(['questions' in i.block(), i.rows(), i.disabled()], [false, [], true]);
  i.type('form-title', 'Join us');
  equal(i.disabled(), false);
  i.press('Apply');
  deepEqual([i.block().title, 'questions' in i.block(), i.disabled()], ['Join us', false, true]);
});

test('written on in the question, Undo, and written back: the row goes when the author leaves', async (t) => {
  const i = mount(t);
  i.type('form-label-', 'Name and age');
  i.undo();
  deepEqual(i.rows(), ['Name and age'], 'what the author is writing stays');
  i.type('form-label-', 'Name');
  i.focus('form-placeholder-');
  await i.turn();
  i.leavePanel();
  await i.turn();
  deepEqual(['questions' in i.block(), i.rows(), i.disabled()], [false, [], true]);
});

test('words written in the question before Undo are kept, and can be applied', (t) => {
  const i = mount(t);
  i.type('form-label-', 'Name and age');
  i.undo();
  deepEqual(['questions' in i.block(), i.rows(), i.disabled()], [false, ['Name and age'], false]);
  i.press('Apply');
  deepEqual([i.block().questions.map((/** @type {any} */ each) => each.prompt), i.rows(), i.disabled()],
    [['Name and age'], ['Name and age'], true]);
});
