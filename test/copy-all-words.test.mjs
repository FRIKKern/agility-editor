// Somebody else has saved, and the author presses Copy my edit on Agility's own page: every word they have written is
// copied, also what is in an open "Edit paragraph" form and in fields that can't be applied, each with the name of
// where it stands (docs/TEXT-OWNER.md, "Refused: someone else's version"). Whole, and without a browser. When the
// button is there, and what Load asks, is in copy-and-load.test.mjs.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { conflict } from '../test-support/both-saved.mjs';
import { settled } from '../test-support/own-page.mjs';

const MINE = 'Another paragraph mine', FORM = 'Edit paragraph on “Another paragraph mine”';
const TARGET = 'Link target on “Welcome”: opening hours';
const copy = (/** @type {string[]} */ ...lines) => [MINE, ['Not applied:', ...lines].join('\n')].join('\n\n');

test('words after a picture in the open form keep Copy available on an otherwise unchanged page', async (t) => {
  const p = await conflict(t, [], '');
  await p.openForm('data:image/png;base64,AAAA\nKeep this sentence.');
  equal(p.byId('copy-edit').hidden, false);
  equal(await p.copy(), 'Not applied:\nEdit paragraph on “Another paragraph”: Keep this sentence.');
  equal(p.note(), 'Copied. Not in the copy: the picture from your computer.');
});

test('nothing is open: the copy is as it was', async (t) => {
  const p = await conflict(t);
  equal(await p.copy(), MINE);
  equal(p.note(), 'Copied.');
});

test('the form is open: its words are copied, with the name of the paragraph', async (t) => {
  const p = await conflict(t);
  await p.openForm(`${MINE} and more`);
  equal(await p.copy(), copy(`${FORM}: ${MINE} and more`));
  equal(p.note(), 'Copied.');
  ok(p.form() && p.asks());
});

test('a form without a change is not copied', async (t) => {
  const p = await conflict(t);
  await p.openForm('');
  equal(await p.copy(), MINE);
});

test('a line break and a link in the form, and an address that isn’t used', async (t) => {
  const p = await conflict(t);
  await p.openForm('First line\nSecond line');
  const [words, link] = p.form().querySelectorAll('textarea, input');
  words.setSelectionRange(0, 5);
  p.input(link, 'https://example.org/a');
  await p.click('Apply link');
  equal(await p.copy(), copy(`${FORM}: First (https://example.org/a) line\nSecond line`));
  p.input(link, 'javascript:alert(1)');
  equal(await p.copy(), copy(`${FORM}: First (https://example.org/a) line\nSecond line`,
    `Link URL in ${FORM}: javascript:alert(1)`), 'one that can’t be used is plain text');
});

test('a refused field: its words are copied, also when another block is chosen', async (t) => {
  const p = await conflict(t);
  await p.target();
  equal(await p.copy(), copy(TARGET));
  equal(p.note(), 'Copied.');
  p.editor.focusBlock('p1');
  await settled();
  equal(await p.copy(), copy(TARGET));
});

test('the form and a refused field, both', async (t) => {
  const p = await conflict(t);
  await p.target();
  await p.openForm('In the form');
  equal(await p.copy(), copy(`${FORM}: In the form`, TARGET));
});

test('an address that is refused is copied as text, and a picture in its place is not', async (t) => {
  const p = await conflict(t, [{ id: 'a1', type: 'action', label: 'Read on', href: '#top' },
    { id: 'f1', type: 'figure', src: '/a.png', alt: 'A shape' }]);
  p.editor.focusBlock('a1');
  await settled();
  await p.fill(p.field('href'), 'javascript:alert(1)');
  const link = 'on “Read on”: javascript:alert(1)';
  const got = await p.copy() ?? '';
  ok(got.includes(link), got);
  p.editor.focusBlock('f1');
  await settled();
  await p.fill(p.field('src'), 'data:image/svg+xml,<svg>');
  const next = await p.copy() ?? '';
  ok(next.includes(link) && !next.includes('data:'), next);
  equal(p.note(), 'Copied. Not in the copy: the picture from your computer.');
});

test('items of a list, by their names, and its start number', async (t) => {
  const p = await conflict(t, [{ id: 'l1', type: 'list', ordered: true, items: ['One', 'Two'] }]);
  p.editor.focusBlock('l1');
  await settled();
  const start = p.field('list-start');
  start.focus();
  p.input(start, '1.5');
  p.input(p.document.querySelectorAll('[name=list-item]')[1], 'Two and a half');
  start.blur();
  await settled();
  const got = await p.copy() ?? '';
  ok(got.startsWith(`${MINE}\n\nNot applied:\nItem 2 on “`) && !got.includes('One\n'), got);
  ok(/”: Two and a half\nStart number on “.*”: 1\.5$/.test(got), got);
});

test('a new field that isn’t added, and a number under Layout', async (t) => {
  const p = await conflict(t);
  const [name, title] = p.document.querySelectorAll('[data-slot=agility-field-creation] input');
  p.editor.focusBlock('h1');
  await settled();
  await p.fill(name, 'two words');
  await p.fill(title, 'Opening hours');
  await p.click('Layout');
  await p.fill(p.document.querySelector('[data-slot=agility-place-inspector] input[name=row]'), '0');
  equal(await p.copy(), copy('Field name on “Welcome”: two words', 'Field title on “Welcome”: Opening hours',
    'Row under Layout on “Welcome”: 0'));
});

test('questions of a form, also when another block is chosen', async (t) => {
  const p = await conflict(t, [{ id: 'q1', type: 'form', title: 'Ask', questions: [
    { id: 'a', type: 'text', prompt: 'Your name' }, { id: 'b', type: 'text', prompt: 'Your town' }] }]);
  p.editor.focusBlock('q1');
  await settled();
  p.field('form-label-0').focus();
  p.input(p.field('form-label-0'), '');
  p.input(p.field('form-label-1'), 'Where do you live?');
  p.field('form-label-0').blur();
  p.editor.focusBlock('h1');
  await settled();
  equal(await p.copy(), copy('Question 2 on “Ask”: Where do you live?'));
});

test('a text on the canvas that is refused, and stays open', async (t) => {
  const p = await conflict(t);
  await p.write('h1', ' all', '');
  p.editor.readOnly = true;
  p.at().blur();
  await settled();
  equal(await p.copy(), copy('The open text on “Welcome”: Welcome all'));
  equal(p.note(), 'Copied.');
  p.editor.readOnly = false;
});

test('a refused text that is typed back to what the page has is not copied, and what isn’t applied is', async (t) => {
  const p = await conflict(t);
  p.editor.focusBlock('h1');
  await settled();
  await p.fill(p.document.querySelector('[data-slot=agility-field-creation] input'), 'two words');
  await p.write('h1', ' all', '');
  p.editor.readOnly = true;
  const box = p.at();
  box.blur();
  await settled();
  const field = 'Field name on “Welcome”: two words';
  equal(await p.copy(), copy('The open text on “Welcome”: Welcome all', field));
  p.input(box, 'Welcome');
  await settled();
  ok(box.isConnected && box.title, 'it is still open, with the reason');
  equal(await p.copy(), copy(field));
  p.editor.readOnly = false;
});

test('the clipboard says no: the bar says so, and every word is still there', async (t) => {
  const p = await conflict(t);
  await p.target();
  await p.openForm('In the form');
  p.refuse();
  equal(await p.copy(), undefined);
  equal(p.note(), 'Couldn’t copy. Select the words on the page and copy them yourself.');
  ok(p.asks());
});

test('the page is as it was, and only the form has words: Copy is there for them, and goes with them', async (t) => {
  const p = await conflict(t, [], '');
  equal(p.byId('copy-edit').hidden, true);
  await p.openForm('In the form');
  equal(p.byId('copy-edit').hidden, false);
  equal(await p.copy(), 'Not applied:\nEdit paragraph on “Another paragraph”: In the form');
  await p.click('Cancel paragraph');
  p.editor.focusBlock('h1');
  await settled();
  equal(p.byId('copy-edit').hidden, true);
});

test('Load says how to keep the words that aren’t applied', async (t) => {
  const p = await conflict(t);
  await p.target();
  await p.press(p.byId('load-newer'));
  equal(p.question(), 'Your unsaved edit and words you haven’t applied will be lost. '
    + 'Press Copy my edit first to keep your words.');
});
