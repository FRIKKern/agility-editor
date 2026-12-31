// Words that were written over in several places: the bar names those that were lost, each by itself, and none of the
// words between them, which are still in the text. Without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { added } from '../src/canvas/changed-words.js';
import { own, quiet } from '../test-support/held-saves.mjs';
import { later, slow } from '../test-support/slow-app.mjs';

const CAT = 'The cat sat on mats';

for (const [what, was, now, letters] of /** @type {[string, string, string, string][]} */ ([
  ['two words between', CAT, 'The dog sat on logs', 'dog … logs'],
  ['the same word twice', 'no yes no', 'on yes on', 'on … on'],
  ['Japanese', '今日は天気がいいです', '明日は雨がいいです', '明日 … 雨'],
])) test(`the words between aren’t named: ${what}`, () => {
  for (const caret of [-1, now.length]) equal(added(was, now, caret), letters);
});

// Written anew, a sentence has four new words or more near each other. The author wants it back, not in pieces.
for (const [what, was, now, letters] of /** @type {[string, string, string, string][]} */ ([
  ['in two places', 'He came home late', 'Nobody was ever home that early', 'Nobody was ever home that early'],
  ['Norwegian', 'Han vokste opp på en gård i Nord-Norge', 'Barndommen hans var på en liten gård langt mot nord',
    'Barndommen hans var på en liten gård langt mot nord'],
])) test(`a sentence that is written anew: ${what}`, () => {
  for (const caret of [-1, now.length]) equal(added(was, now, caret), letters);
});

// None of these words is in the text. Of the letters alone nobody could tell what they were: “, … !”.
for (const [was, now, letters] of [['hello world today', 'hello, world! today', 'hello, world!'],
  ['an old window', 'an olds windows', 'olds windows']]) {
  test(`words next to each other that each got letters are named whole: ${letters}`, () => {
    equal(added(was, now), letters);
  });
}

/** @param {any} me @returns {string[]} */
const bar = (me) => [...me.editor.querySelectorAll('[data-slot=agility-said-line] > div')]
  .filter((/** @type {HTMLElement} */ at) => !at.closest('[hidden]'))
  .map((/** @type {HTMLElement} */ at) => at.textContent.trim()).filter((said) => /^Not (written|saved): /.test(said));
/** “cat” and “mats” are written over in the open text. @param {any} me */
async function writes(me) {
  for (const [letters, from, to] of /** @type {const} */ ([['logs', 15, 19], ['dog', 4, 7]])) {
    me.box().setSelectionRange(from, to);
    await me.type(letters);
  }
  equal(me.box().value, 'The dog sat on logs');
}
/** Somebody else does this. @param {any} me @param {object} step */
function others(me, step) {
  me.editor.accept = null;
  ok(me.editor.apply(step, 'Changed'));
}
const GONE = { op: 'remove-block', id: 'p1' }, LOST = '“dog … logs”';
const page = (words = CAT) => Object.entries({ h1: 'Draft', p1: words })
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

for (const [what, theirs, lost] of /** @type {[string, string, string][]} */ ([
  ['', '', LOST],
  [', and somebody else changed the word next to the author’s', 'The cat lay on mats', '“dog sat … logs”'],
  [', and somebody else wrote one of the same words', 'The dog sat on mats', '“logs”'],
])) test(`an app says no${what}, and the text is deleted: what the text hasn’t got is named`, async (t) => {
  const me = await slow(t, page());
  await me.open('p1');
  await writes(me);
  await me.key('Escape');
  me.fail('no');
  for (let i = 0; i < 5 && me.waiting(); i++) { await me.answer(); await later(); }
  me.fail('');
  if (theirs) others(me, { op: 'patch-block', id: 'p1', set: { text: theirs } });
  await later(60);
  others(me, GONE);
  await later(60);
  deepEqual(bar(me), [`Not saved: ${lost}. The text it was in is gone.`]);
});

test('Agility’s own page, when it was locked as the author wrote, and the text is deleted', async (t) => {
  const me = await own(t), { editor } = me;
  ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text: CAT } }, 'Changed'));
  await me.open('p1');
  await writes(me);
  editor.readOnly = true;
  await me.key('Escape');
  await quiet();
  editor.readOnly = false;
  others(me, GONE);
  await later(60);
  deepEqual(bar(me), [`Not saved: ${LOST}. The text it was in is gone.`]);
});
