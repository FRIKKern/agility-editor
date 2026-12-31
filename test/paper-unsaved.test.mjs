// Paper never says a page is saved while words of the author's are not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { HEAD, NOT_SAVED, paper, TEXT } from '../test-support/paper-app.mjs';
import { long } from '../test-support/save-answers.mjs';

/** Every text the status line had, also those that stood for a moment. @param {any} status */
function said(status) {
  /** @type {string[]} */ const all = [];
  const text = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Object.getPrototypeOf(
    Object.getPrototypeOf(Object.getPrototypeOf(status)))), 'textContent');
  Object.defineProperty(status, 'textContent', { configurable: true,
    get() { return text.get.call(status); }, set(next) { all.push(next); text.set.call(status, next); } });
  return all;
}

test('an edit made while a save is refused is saved again, with the new count', async (t) => {
  const { backend, status, state, write } = await paper(t);
  backend.answer = 'strict-several';
  backend.during = () => write(long(550));
  write(long(612));
  await state('error');
  await pause(500);
  assert.equal(backend.saves, 2);
  assert.ok(status.textContent.includes(TEXT(550)), status.textContent);
  await pause(800);
  assert.equal(backend.saves, 2, 'nothing changed since, so nothing is sent');
});

test('an edit made while a save is limited waits for the pause Barkpark asked for', async (t) => {
  const { backend, state, write, kept } = await paper(t);
  backend.answer = 'production-too-many';
  backend.during = () => { write('Two'); };
  write('One');
  await pause(700);
  backend.answer = undefined;
  assert.equal(backend.saves, 1);
  await state('saved');
  assert.equal(backend.saves, 2);
  assert.equal(kept(), 'Two');
});

test('Paper passes on how long Barkpark asked to wait', async (t) => {
  const { backend, state, write } = await paper(t);
  backend.answer = () => Response.json({ error: { details: { retry_after: 0 } } },
    { status: 429, headers: { 'retry-after': '2' } });
  write('One');
  await state('error');
  backend.answer = undefined;
  write('Two');
  await pause(1500);
  assert.equal(backend.saves, 1);
  await state('saved');
});

test('Saved is not said, even for a moment, while a newer edit is unsaved', async (t) => {
  const { backend, status, state, write, kept } = await paper(t);
  const all = said(status);
  backend.during = () => { write('Two'); };
  write('One');
  await state('saved');
  assert.equal(kept(), 'Two');
  assert.equal(all.filter((text) => text.startsWith(HEAD + 'Saved')).length, 1, all.join(' | '));
});

test('words in an open box on the canvas are unsaved until the box is done', async (t) => {
  const { backend, get, status, editor, state, type, kept, leave } = await paper(t);
  const node = get('[data-block-id=p1]');
  assert.ok(editor.focusBlock('p1'));
  const press = (/** @type {any} */ target, /** @type {string} */ key) => target.dispatchEvent(
    new document.defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  press(node, 'Enter');
  const box = get('[data-slot=agility-text]');
  assert.ok(box, 'Enter opens the box');
  assert.equal(leave(), false);
  type(box, 'Half a sentence');
  assert.equal(status.textContent, HEAD + 'Unsaved changes');
  assert.equal(get('#reopen').disabled, true);
  assert.equal(leave(), true);
  // Another block is saved meanwhile. The page is not all saved for that.
  const all = said(status);
  editor.dispatchEvent(new CustomEvent('bp-agility:ops', { detail: {} }));
  get('#save').click();
  await pause(100);
  assert.equal(backend.saves, 1);
  assert.equal(all.some((text) => text.includes('Saved')), false, all.join(' | '));
  assert.equal(status.dataset.state, 'dirty');
  press(get('[data-slot=agility-text]'), 'Escape');
  if (get('[data-slot=agility-text]')) assert.fail('Escape ends the box');
  if (kept() !== 'Half a sentence' && editor.section.blocks[1].text === 'Half a sentence') await state('saved');
  assert.equal(status.textContent, HEAD + 'Saved');
  assert.equal(leave(), false);
});

test('words or marks in the paragraph form are unsaved until it is applied or cancelled', async (t) => {
  const { get, status, editor, press, type, leave } = await paper(t);
  editor.select(['p1']);
  press('Edit paragraph');
  assert.equal(leave(), false, 'opening it changes nothing');
  press('Italic');
  assert.equal(leave(), false, 'no words were selected');
  get('textarea[aria-label="Paragraph text"]').setSelectionRange(0, 5);
  press('Italic');
  assert.equal(leave(), true);
  assert.equal(status.textContent, HEAD + 'Unsaved changes');
  press('Cancel paragraph');
  assert.equal(status.textContent, HEAD + 'Saved');
  assert.equal(leave(), false);
  press('Edit paragraph');
  type(get('textarea[aria-label="Paragraph text"]'), 'Half a sentence');
  assert.equal(leave(), true);
  get('#save').click();
  assert.equal(status.textContent,
    HEAD + 'Unsaved changes. Apply or cancel the paragraph edit first, then save.');
  press('Cancel paragraph');
  assert.equal(leave(), false);
});

test('Save over an open paragraph form loses no edit', async (t) => {
  const { backend, get, editor, press, write, kept } = await paper(t);
  write('First edit');
  editor.select(['p1']);
  press('Edit paragraph');
  get('#save').click();
  press('Cancel paragraph');
  await pause(900);
  assert.equal(kept(), 'First edit');
  assert.equal(backend.saves, 1);
});

test('Save over an open paragraph form says what is unsaved, until the form is closed', async (t) => {
  const { backend, get, status, editor, state, press, write, kept, leave } = await paper(t);
  write('First edit');
  editor.select(['p1']);
  press('Edit paragraph');
  get('#save').click();
  assert.equal(status.textContent,
    HEAD + 'Unsaved changes. Apply or cancel the paragraph edit first, then save.');
  await pause(800);
  assert.equal(backend.saves, 0);
  assert.match(status.textContent, /Unsaved changes\. Apply or cancel/, 'it stands while the form is open');
  assert.equal(leave(), true);
  press('Cancel paragraph');
  await state('saved');
  assert.equal(kept(), 'First edit');
  assert.equal(status.textContent, HEAD + 'Saved');
  assert.equal(leave(), false);
  press('Edit paragraph');
  get('#save').click();
  assert.equal(status.textContent, HEAD + 'Apply or cancel the paragraph edit first, then save.');
  press('Cancel paragraph');
  await state('saved');
  assert.equal(backend.saves, 1, 'nothing was unsaved, so nothing is sent');
});

test('a failed Reopen leaves the save that was waiting', async (t) => {
  const { get, status, editor, state, write, lose, find } = await paper(t);
  lose();
  write('Words to keep');
  await state('error');
  editor.undo();
  get('#reopen').click();
  await pause(50);
  find();
  await pause(900);
  assert.equal(status.textContent, HEAD + 'Saved');
});

test('a failed Reopen gives a reason once', async (t) => {
  const { get, status, editor, state, write, lose } = await paper(t);
  lose();
  write('Words to keep');
  await state('error');
  editor.undo();
  get('#reopen').click();
  await pause(50);
  assert.equal(status.textContent, NOT_SAVED.trim() + ' Could not reopen the page.\n'
    + 'Could not reach Barkpark. Check your connection and try again.');
});

test('Reopen waits while an open box holds words, also after an unconfirmed save', async (t) => {
  const { get, editor, state, press, type, write, lose } = await paper(t);
  lose();
  write('Words to keep');
  await state('error');
  editor.undo();
  await state('error');
  assert.equal(get('#reopen').disabled, false);
  editor.select(['p1']);
  press('Edit paragraph');
  type(get('textarea[aria-label="Paragraph text"]'), 'Half a sentence');
  assert.equal(get('#reopen').disabled, true);
  press('Cancel paragraph');
  assert.equal(get('#reopen').disabled, false);
});

test('Go to a block that was deleted says so, and focus is there', async (t) => {
  const { backend, get, editor, state, write } = await paper(t);
  backend.answer = 'strict-several';
  write(long(612));
  await state('error');
  const button = get('#go-to-fix button');
  button.focus();
  assert.ok(editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
  button.focus();
  button.click();
  assert.equal(document.activeElement.textContent, 'That block is no longer on the page.');
  assert.ok(get('#go-to-fix').contains(document.activeElement));
  assert.equal(document.activeElement.getAttribute('role'), 'status');
  await state('error');
  assert.notEqual(document.activeElement, document.body, 'the next answer keeps focus');
});

test('a failed Reopen after an unconfirmed save still says the page is not saved', async (t) => {
  const { get, status, editor, state, write, leave, lose } = await paper(t);
  lose();
  write('Words to keep');
  await state('error');
  editor.undo();
  await state('error');
  assert.equal(get('#reopen').disabled, false);
  get('#reopen').click();
  await pause(50);
  assert.equal(status.textContent.startsWith(NOT_SAVED.trim()), true, status.textContent);
  assert.match(status.textContent, /Could not reopen the page\./);
  assert.equal(status.hasAttribute('data-not-saved'), true);
  assert.equal(leave(), true);
});
