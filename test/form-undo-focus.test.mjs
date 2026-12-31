import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

for (const key of ['window', 'document', 'Node', 'Element', 'ShadowRoot', 'MutationObserver', 'AbortController',
  'HTMLButtonElement', 'HTMLInputElement', 'HTMLFieldSetElement', 'HTMLFormElement', 'HTMLLabelElement',
  'HTMLSelectElement', 'HTMLTextAreaElement', 'getComputedStyle']) globalThis[key] = view[key];
// jsdom lacks these form-associated control methods.
view.ElementInternals.prototype.setFormValue ??= () => {};
view.ElementInternals.prototype.setValidity ??= () => {};
await import('@agility/editor/parts');

const [name, town, day] = ['Name', 'Town', 'Day'].map((prompt, i) =>
  ({ id: 'q' + i, type: 'text', prompt, placeholder: 'Example' }));
async function page(t, questions = [name, town]) {
  const p = await ownPage(t, pageWith({ type: 'form', id: 'f', title: 'Book', submit: 'Send', questions }));
  p.s.hold = false;
  p.editor.focusBlock('f');
  await settled();
  const find = label => document.querySelector(
    `input[aria-label="${label}"],ui-button[aria-label="${label}"] [data-slot=button]`);
  const check = label => {
    const target = find(label);
    ok(target && !target.closest('[hidden], [data-disabled]'), label);
    ok(p.at() === target, `wanted ${label}, focused ${p.at().getAttribute('aria-label') ?? p.at().localName}`);
    return target;
  };
  const focus = label => { find(label).focus(); return check(label); };
  const change = next => ok(p.editor.apply({ op: 'patch-block', id: 'f', set: { questions: next } }));
  return { ...p, focus, check, change, stored: () => p.editor.section.blocks[1].questions };
}

test('Undo of Question 1 leaves Enter on Remove question 2', async t => {
  const { focus, key, type, stored } = await page(t);
  focus('Question 1');
  await type('s');
  await key('Escape');
  equal(stored()[0].prompt, 'Names');
  focus('Remove question 2');
  await key('z', { ctrlKey: true });
  deepEqual(stored(), [name, town]);
  await key('Enter');
  equal(document.querySelectorAll('input[name^=form-label]').length, 1);
  equal(document.querySelector('input[aria-label="Question 1"]').value, 'Name');
});

for (const side of ['undo', 'redo']) {
  test(side + ' follows the question id even when the words are the same', async t => {
    const other = { ...town, id: 'other' };
    const { editor, focus, check, change, key, stored } = await page(t, [town, other, name]);
    change([other, name, town]);
    await settled();
    const redo = side === 'redo';
    if (redo) { editor.undo(); await settled(); }
    focus(redo ? 'Remove question 1' : 'Remove question 3');
    await key('z', { ctrlKey: true, shiftKey: redo });
    equal(stored()[redo ? 2 : 0].id, town.id);
    check(redo ? 'Remove question 3' : 'Remove question 1');
  });
}

for (const suffix of ['', ' example']) {
  test('a moved question keeps its selection in Question 2' + suffix, async t => {
    const { focus, change, check } = await page(t);
    focus('Question 2' + suffix).setSelectionRange(1, 3, 'backward');
    change([town, name]);
    await settled();
    const field = check('Question 1' + suffix);
    deepEqual([field.selectionStart, field.selectionEnd, field.selectionDirection], [1, 3, 'backward']);
  });
}

for (const [from, after, to] of [
  ['Move up question 2', [day, town, name], 'Move up question 2'],
  ['Move down question 2', [town, day, name], 'Move down question 1'],
  ['Move down question 2', [day, name, town], 'Move up question 3'],
  ['Remove question 2', [town], 'Question 1'],
  ['Remove question 2', [name, day], 'Add question'],
]) {
  test(from + ' goes to ' + to, async t => {
    const { focus, change, check } = await page(t, [name, town, day]);
    focus(from);
    change(after);
    await settled();
    check(to);
  });
}

test('unapplied words and their selection stay in the original input', async t => {
  const { focus, change, type, at, stored } = await page(t);
  const field = focus('Question 2');
  await type('s');
  field.setSelectionRange(1, 4);
  change([day, name, town]);
  await settled();
  deepEqual(stored(), [day, name, town]);
  ok(at() === field);
  deepEqual([field.value, field.selectionStart, field.selectionEnd], ['Towns', 1, 4]);
});

test('the author moves on before the new buttons are ready', async t => {
  const { focus, change, at } = await page(t);
  focus('Remove question 2');
  change([town, name]);
  const next = focus('Question 2');
  await settled();
  ok(at() === next);
});

test('a redraw leaves focus outside the questions alone', async t => {
  const { focus, change, at } = await page(t);
  const add = focus('Add question');
  change([town, name]);
  await settled();
  ok(at() === add);
});

for (const how of ['hidden', 'locked', 'another block']) {
  test('no return when ' + how, async t => {
    const { editor, focus, change, at } = await page(t);
    const button = focus('Remove question 2');
    const inspector = button.closest('[data-slot=agility-block-inspector]');
    change([town, name]);
    if (how === 'hidden') inspector.hidden = true;
    if (how === 'locked') editor.readOnly = true;
    if (how === 'another block') editor.select(['top']);
    await settled();
    ok(!button.isConnected);
    ok(at() === document.body);
  });
}

test('two redraws before the buttons connect use the last order', async t => {
  const { focus, change, check } = await page(t);
  focus('Remove question 2');
  change([town, name]);
  change([day, name, town]);
  await settled();
  check('Remove question 3');
});

test('Undo with a shared id keeps Enter from removing the first question', async t => {
  const second = { ...town, id: name.id };
  const { focus, type, key, stored } = await page(t, [name, second]);
  focus('Question 1');
  await type('s');
  await key('Escape');
  equal(stored()[0].prompt, 'Names');
  focus('Remove question 2');
  await key('z', { ctrlKey: true });
  deepEqual(stored(), [name, second]);
  await key('Enter');
  focus('Add question').blur();
  await settled();
  deepEqual(stored(), [name, second]);
});

test('Undo restores a shared id without sending typing to the first example', async t => {
  const second = { ...town, id: name.id };
  const { focus, change, editor, check, stored } = await page(t, [name, second, day]);
  change([second, day]);
  await settled();
  focus('Question 1 example');
  editor.undo();
  await settled();
  deepEqual(stored(), [name, second, day]);
  check('Add question');
});

test('Redo removes a question with a shared id and leaves its neighbour alone', async t => {
  const second = { ...town, id: name.id };
  const { focus, change, editor, key, check, stored } = await page(t, [name, second, day]);
  change([name, day]);
  await settled();
  editor.undo();
  await settled();
  deepEqual(stored(), [name, second, day]);
  focus('Remove question 2');
  await key('z', { ctrlKey: true, shiftKey: true });
  deepEqual(stored(), [name, day]);
  check('Add question');
});

test('a shared id between two redraws cannot pass Remove to the other question', async t => {
  const second = { ...town, id: name.id };
  const { focus, change, editor, check, stored } = await page(t, [name, second, day]);
  change([name, day]);
  await settled();
  focus('Remove question 1');
  editor.undo();
  deepEqual(stored(), [name, second, day]);
  change([second, day]);
  await settled();
  deepEqual(stored(), [second, day]);
  check('Add question');
});
