import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { FORM } from '../src/canvas/open-form.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { wholePage } from '../test-support/whole-page.mjs';

const words = 'One two', href = 'https://example.org/map';

function editing(t, text = words) {
  const page = wholePage(t, { p1: { text } }), { editor, doc, press } = page;
  editor.focusBlock('p1');
  press('Edit paragraph');
  const form = doc.querySelector(FORM), box = form.querySelector('textarea'), link = form.querySelector('input');
  const note = form.lastElementChild;
  equal(note.getAttribute('role'), 'status');
  equal(note.textContent, '');
  equal(box.value, text);
  const write = (field, value, inputType = 'insertText') => {
    field.focus();
    field.value = value;
    field.dispatchEvent(new doc.defaultView.InputEvent('input', { bubbles: true, inputType }));
  };
  function mark(label, from, to) {
    box.setSelectionRange(from, to);
    press(label);
    ok(note.isConnected);
    equal(doc.activeElement, box);
    deepEqual([box.selectionStart, box.selectionEnd], [from, to]);
    return note.textContent;
  }
  return { ...page, form, box, link, note, write, mark, shown: () => editor.querySelector('[data-block-id=p1] p') };
}

for (const [action, before, address] of [
  ['Italics applied to', '', null], ['Italics removed from', 'italic', null],
  ['Link applied to', '', href], ['Link changed for', href, 'https://example.org/new'],
  ['Link removed from', href, ''],
]) test(`${action} the whole marked character, said once`, t => {
  const { doc, link, note, write, mark, shown } = editing(t, 'A cafe\u0301 here');
  const label = address === null ? 'Italic' : 'Apply link';
  if (before) {
    if (before === href) write(link, href);
    mark(label, 2, 7);
  }
  if (address !== null) write(link, address);
  const changes = new doc.defaultView.MutationObserver(() => {});
  changes.observe(note, { childList: true, subtree: true });
  const result = mark(label, 2, 6); // the accent is outside the selection but inside the mark
  const marked = shown().querySelector('em, a');
  equal(marked?.textContent, action.includes('removed') ? undefined : 'cafe\u0301');
  if (address) equal(marked.getAttribute('href'), address);
  deepEqual(changes.takeRecords().flatMap(r => [...r.addedNodes].map(n => n.textContent)), [result]);
  equal(result, `${action} “cafe\u0301”.`);
});

test('the same words marked twice in a row change the live text, with a short quote each time', t => {
  const word = 'a'.repeat(50), cut = 'a'.repeat(47) + '…';
  const { mark } = editing(t, word + ' ' + word);
  equal(mark('Italic', 0, 50), `Italics applied to “${cut}”.`);
  equal(mark('Italic', 51, 101), `Italics applied to “${cut}” in this selection.`);
});

test('Italic speaks twice when the second selection is partly italic, then announces removal', t => {
  const { mark, shown } = editing(t);
  const one = mark('Italic', 0, 3);
  equal(shown().querySelector('em').textContent, 'One');
  const both = mark('Italic', 0, 7);
  equal(shown().querySelector('em').textContent, words);
  const off = mark('Italic', 0, 7);
  equal(shown().querySelector('em'), null);
  equal(shown().textContent, words);
  deepEqual([one, both, off], ['Italics applied to “One”.', 'Italics applied to “two”.',
    'Italics removed from “One two”.']);
});

test('Apply link distinguishes a new address, the same address, removal and an already plain selection', t => {
  const { mark, shown, write, link, note } = editing(t);
  write(link, href);
  const apply = () => mark('Apply link', 4, 7);
  const added = apply(), same = apply();
  equal(shown().querySelector('a').getAttribute('href'), href);
  equal(shown().querySelector('a').textContent, 'two');
  write(link, '');
  equal(note.textContent, '');
  const removed = apply(), plain = apply();
  equal(shown().querySelector('a'), null);
  equal(shown().textContent, words);
  deepEqual([added, same, removed, plain], ['Link applied to “two”.', 'No link changes.',
    'Link removed from “two”.', 'No link changes.']);
});

test('only the words that changed are named, and none when others stand between them', t => {
  const { mark, shown, write, link } = editing(t, 'For information about the next train see Timetable');
  const apply = (from, to) => mark('Apply link', from, to), other = 'https://example.org/new';
  write(link, href);
  apply(41, 50);
  write(link, '');
  equal(apply(0, 50), 'Link removed from “Timetable”.');
  equal(shown().querySelector('a'), null);
  write(link, href);
  apply(0, 3);
  write(link, other);
  apply(4, 15);
  write(link, href);
  equal(apply(0, 21), 'Link applied to “information about”.', 'one address is replaced and some words get their first');
  write(link, other);
  equal(apply(0, 21), 'Link changed for “For information about”.');
  write(link, href);
  apply(4, 15);
  write(link, other);
  equal(apply(0, 15), 'Link changed for “information”.');
  write(link, href);
  apply(4, 15);
  equal(apply(0, 21), 'Link changed.', 'the words in the middle had this address already');
  mark('Italic', 4, 15);
  equal(mark('Italic', 0, 21), 'Italics applied.');
  equal(mark('Italic', 0, 21), 'Italics removed from “For information about”.');
});

test('a space alone is not named', t => {
  const { mark } = editing(t);
  mark('Italic', 0, 3);
  mark('Italic', 4, 7);
  equal(mark('Italic', 0, 7), 'Italics applied.');
});

test('writing and browser Undo clear the last result, and Apply paragraph keeps the formatted words', t => {
  const { write, box, mark, note, form, press, block } = editing(t);
  const first = mark('Italic', 0, 3);
  write(box, words + '!');
  equal(note.textContent, '');
  const next = mark('Italic', 4, 7);
  write(box, words, 'historyUndo');
  equal(note.textContent, '');
  const last = mark('Italic', 0, 3);
  press('Apply paragraph');
  equal(form.isConnected, false);
  equal(note.textContent, '');
  deepEqual(paragraphRuns(block('p1').content), [{ text: 'One ' }, { text: 'two', italic: true }]);
  deepEqual([first, next, last],
    ['Italics applied to “One”.', 'Italics applied to “two”.', 'Italics removed from “One”.']);
});

test('a selection or address refusal still explains what to fix and leaves the address in place', t => {
  const { press, box, note, write, link, shown } = editing(t);
  box.setSelectionRange(2, 2);
  press('Italic');
  equal(note.textContent, 'Select words to format first.');
  write(link, 'invalid');
  box.setSelectionRange(0, 3);
  press('Apply link');
  equal(note.textContent, 'Enter a valid link.');
  equal(link.value, 'invalid');
  equal(shown().querySelector('em, a'), null);
});

test('taking back italics after another edit still gives the old words warning', t => {
  const { editor, mark, note, shown } = editing(t);
  mark('Italic', 0, 3);
  ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Their words' } }, 'Changed elsewhere'));
  equal(note.textContent, 'The paragraph has changed. Applying this puts these words in its place.');
  equal(mark('Italic', 0, 3),
    'The paragraph has changed. These are its old words, and they won’t take the place of the new ones.');
  equal(shown().querySelector('em'), null);
  equal(shown().textContent, words);
});

const gone = word => `You pressed Cancel, so words you hadn’t applied there are gone: ${word}.`;

async function cancelled(t, word) {
  const page = editing(t);
  page.write(page.box, `${words} ${word}`);
  page.press('Cancel paragraph');
  equal(page.form.isConnected, false);
  equal(page.shown().textContent, words);
  await Promise.resolve(); // fields-said writes the bar in a microtask
  const warning = [...page.doc.querySelectorAll('[data-words]')].find(line => line.textContent === gone(word));
  ok(warning && !warning.closest('[hidden]'));
  return { ...page, warning };
}

test('“applied” in a formatting message does not bring back the word Cancel dropped', async t => {
  const { editor, doc, press, shown, warning } = await cancelled(t, 'applied');
  press('Edit paragraph');
  const form = doc.querySelector(FORM);
  form.querySelector('textarea').setSelectionRange(0, 3);
  press('Italic');
  equal(form.lastElementChild.textContent, 'Italics applied to “One”.');
  editor.select(['h1']);
  await Promise.resolve();
  equal(form.isConnected, false);
  equal(shown().textContent, words);
  equal(shown().querySelector('em').textContent, 'One');
  equal(warning.textContent, gone('applied'));
  ok(warning.isConnected && !warning.closest('[hidden]'));
});

test('the Cancel warning goes when “applied” returns to the paragraph', async t => {
  const { editor, shown, warning } = await cancelled(t, 'applied');
  const text = words + ' applied';
  ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Restored the word'));
  await Promise.resolve();
  equal(shown().textContent, text);
  ok(warning.isConnected);
  equal(warning.textContent, '');
});

test('new words clear the formatting result but keep an unused address and its warning', t => {
  const { editor, write, link, mark, box, note, press } = editing(t);
  const replace = text => ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Changed elsewhere'));
  write(link, href);
  equal(mark('Italic', 0, 3), 'Italics applied to “One”.');
  equal(mark('Italic', 0, 3), 'Italics removed from “One”.');
  replace('Their words');
  deepEqual([box.value, link.value, note.textContent], ['Their words', href, '']);
  press('Apply paragraph');
  const warning = 'Press Apply link to use the address, or empty its box.';
  equal(note.textContent, warning);
  replace('Their next words');
  ok(note.isConnected);
  deepEqual([box.value, link.value, note.textContent], ['Their next words', href, warning]);
});

test('new words that come as the caret returns to the box get no result from the mark before them', t => {
  const { editor, box, mark, note, press, shown, doc } = editing(t);
  mark('Italic', 0, 3);
  press('Apply paragraph');
  equal(shown().querySelector('em').textContent, 'One');
  press('Edit paragraph');
  const form = doc.querySelector(FORM), again = form.querySelector('textarea'), said = form.lastElementChild;
  ok(again !== box && said !== note);
  again.setSelectionRange(0, 3);
  press('Italic');
  equal(said.textContent, 'Italics removed from “One”.');
  let came = 0;
  again.addEventListener('focus', () => {
    came++;
    ok(editor.apply({ op: 'paragraph-content', id: 'p1', set: { text: 'Two' } }, 'Changed elsewhere'));
  }, { once: true });
  press('Italic');
  equal(came, 1);
  equal(doc.activeElement, again);
  equal(again.value, 'Two');
  equal(shown().textContent, 'Two');
  equal(shown().querySelector('em'), null);
  equal(said.textContent, '');
});

test('words written as the caret returns to the box get no result, and the next press and typing work as before', t => {
  const { box, mark, note, write, shown } = editing(t);
  let came = 0;
  box.addEventListener('focus', () => {
    came++;
    write(box, 'New day');
  }, { once: true });
  const during = mark('Italic', 4, 7);
  equal(came, 1);
  equal(box.value, 'New day');
  equal(shown().textContent, 'New day');
  equal(shown().querySelector('em'), null);
  equal(during, '');
  equal(mark('Italic', 4, 7), 'Italics applied to “day”.');
  equal(shown().querySelector('em').textContent, 'day');
  write(box, 'New days');
  equal(note.textContent, '');
});

/** Cancel dropped “Added”. The form is open again, and says that it added https:// to an address. */
async function addressSaid(t) {
  const page = await cancelled(t, 'Added'), { doc, press, write } = page;
  press('Edit paragraph');
  const form = doc.querySelector(FORM), box = form.querySelector('textarea');
  write(form.querySelector('input'), 'example.org');
  box.setSelectionRange(0, 3);
  press('Apply link');
  const line = form.querySelector('[data-slot=agility-address-note]');
  if (!line.textContent) await new Promise(done => {
    new doc.defaultView.MutationObserver(done).observe(line, { childList: true });
  });
  equal(line.textContent, 'Added https:// to the start: https://example.org');
  equal(page.warning.textContent, gone('Added'));
  return { ...page, form, box };
}

test('“Added” in the form’s address line does not bring back the word Cancel dropped', async t => {
  const { editor, form, shown, warning } = await addressSaid(t);
  editor.select(['h1']);
  await Promise.resolve();
  equal(form.isConnected, false);
  equal(shown().textContent, words);
  equal(shown().querySelector('a').textContent, 'One');
  equal(warning.textContent, gone('Added'));
  ok(warning.isConnected && !warning.closest('[hidden]'));
});

test('the Cancel warning goes when “Added” is written in the form again', async t => {
  const { editor, form, box, shown, write, warning } = await addressSaid(t);
  write(box, `${words} Added`);
  editor.select(['h1']);
  await Promise.resolve();
  equal(form.isConnected, false);
  equal(shown().textContent, `${words} Added`);
  ok(warning.isConnected);
  equal(warning.textContent, '');
});
