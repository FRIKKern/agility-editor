// Enter can split words written in a line that someone else is changing. Keep the split with those words.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { changes, escaped, FIRST, PAGES } from '../test-support/letters-below.mjs';
import { quiet, view } from '../test-support/slow-app.mjs';

const stored = (...lines) => ['Nets!', 'old boats', ...lines, FIRST];
const WAIT = 'The page waits for an answer.';

function history(box, inputType, { value, selectionStart, selectionEnd }) {
  box.dispatchEvent(new view.InputEvent('beforeinput', { bubbles: true, inputType }));
  box.value = value;
  box.setSelectionRange(selectionStart, selectionEnd);
  box.dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType }));
}
const state = ({ value, selectionStart, selectionEnd }) => ({ value, selectionStart, selectionEnd });

for (const [course, expected] of [
  ['end', ['one', 'two shore']],
  ['middle', ['one', 'two shore']],
  ['twice', ['one', 'two', 'three shore']],
  ['Undo', ['one', 'shore']],
  ['Redo', ['one', 'two shore']],
  ['last line', ['one', 'two shore']],
]) test(`someone changes the sent line after a split (${course})`, async t => {
  const me = await escaped(t, PAGES[0][1]);
  await me.type('shore');
  if (course === 'last line') me.click('shore', 0);
  else me.click('red nets', course === 'middle' ? 4 : 8);
  await me.type(' one');
  await me.enter();
  const box = me.box(), before = state(box);
  await me.type('two ');
  if (course === 'twice') { await me.enter(); await me.type('three '); }
  if (course === 'Undo' || course === 'Redo') {
    const after = state(box);
    history(box, 'historyUndo', before);
    if (course === 'Redo') history(box, 'historyRedo', after);
  }
  equal(me.waiting(), 1);
  changes(me.editor, 'red nets', 'Theirs');
  await me.answer();
  deepEqual(await me.sent(), stored('Theirs', ...expected));
  equal(me.waiting(), 0);
});

for (const answer of ['yes', 'no']) test(`the split stays where it was typed on a plain ${answer}`, async t => {
  const me = await escaped(t, PAGES[0][1]);
  await me.type('shore');
  me.click('red nets');
  await me.type(' one');
  await me.enter();
  await me.type('two ');
  equal(me.waiting(), 1);
  if (answer === 'no') await me.no();
  else await me.answer();
  deepEqual(await me.sent(), stored('red nets one', 'two', 'shore'));
});

async function resend(t) {
  const me = await escaped(t, PAGES[0][1]);
  await me.type('xy');
  await me.enter();
  await me.type('uv');
  me.click('nets', 0, 4);
  await me.press('Backspace');
  me.click('xy', 1);
  changes(me.editor, 'red nets', 'Theirs');
  await me.answer();
  deepEqual(me.texts(), stored('Theirs'));
  await me.key('Escape');
  equal(me.waiting(), 1);
  me.click('xy');
  const box = me.box();
  equal(box.value.slice(box.selectionStart - 2, box.selectionStart), 'xy');
  me.event('compositionstart');
  box.setRangeText('か', box.selectionStart, box.selectionEnd, 'end');
  me.event('input');
  const note = me.editor.querySelector('[data-slot=agility-key-note]');
  const read = () => [note.closest('[hidden]') ? '' : note.dataset.said ?? note.textContent, note.textContent];
  return { me, box, read };
}

for (const answer of ['yes', 'no']) test(`the wait ends during composition on a ${answer}`, async t => {
  const { me, box, read } = await resend(t);
  if (answer === 'no') me.fail('no');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await me.answer();
    me.fail('');
    const now = read();
    t.mock.timers.tick(3100);
    await quiet();
    equal(me.waiting(), 0);
    equal(me.box(), box);
    ok(box.hasAttribute('data-composing'));
    ok(box.value.includes('xyか'));
    deepEqual(me.texts(), answer === 'yes' ? stored('Theirs', 'xy', 'uv') : stored('Theirs'));
    deepEqual([...now, ...read()].map(text => text.includes(WAIT)), [false, false, false, false]);
  } finally {
    t.mock.timers.reset();
    me.event('compositionend');
  }
});

test('the pending answer is visible throughout composition and leaves the rest of the note intact', async t => {
  const { me, read } = await resend(t);
  const kept = 'Letters are kept, but that did nothing to the words above.';
  deepEqual(read(), [`${WAIT} ${kept}`, `${WAIT} ${kept}`]);
  await me.answer();
  equal(me.waiting(), 0);
  deepEqual(read(), [kept, kept]);
  me.event('compositionend');
  deepEqual(await me.sent(), stored('Theirs', 'xy', 'かuv'));
});

test('other messages in the same live region are still read in order, including repeats', async t => {
  const { putSaid, sayIn, stopSaid } = await import('../src/chrome/said-place.js');
  const editor = view.document.createElement('main');
  editor.innerHTML = '<div data-slot="agility-bar"></div>';
  view.document.body.append(editor);
  t.after(() => { stopSaid(editor); editor.remove(); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const note = view.document.createElement('p'), save = view.document.createElement('p');
  ok(putSaid(editor, [note], 'answer'));
  ok(putSaid(editor, [save], 'saving'));
  const aloud = editor.querySelector('[data-slot=agility-said-aloud][role=status]');
  const read = () => [...aloud.children].map(line => line.textContent);
  sayIn(note, 'Moved.');
  sayIn(save, 'Saving…');
  sayIn(note, 'Moved.');
  sayIn(note, '');
  t.mock.timers.tick(50);
  deepEqual(read(), ['Moved.', 'Saving…', 'Moved.']);
  t.mock.timers.tick(2000);
  deepEqual(read(), []);
});
