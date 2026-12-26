// Words that were written over in several places: the bar names those that were lost, each by itself, and none of the
// words between them, which are still in the text. Without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { added } from '../src/canvas/changed-words.js';
import { own, quiet } from '../test-support/held-saves.mjs';
import { later, slow } from '../test-support/slow-app.mjs';

const CAT = 'The cat sat on mats', LONG = 'x'.repeat(300);

for (const [what, was, now, letters] of /** @type {[string, string, string, string][]} */ ([
  ['two words between', CAT, 'The dog sat on logs', 'dog … logs'],
  ['one word between', 'cat and mat', 'dog and log', 'dog … log'],
  ['three places', 'a one b two c', 'x one y two z', 'x … y … z'],
  ['the same word twice', 'no yes no', 'on yes on', 'on … on'],
  ['the word between is one that was lost too', 'cat on mat', 'on on on', 'on on'],
  ['a word that went, and one written over', 'one two three', '1 two', '1'],
  ['a letter more in the second: the whole word, as before', 'The cat sat by window', 'The dog sat by windows',
    'dog … windows'],
  ['a comma more', 'The cat sat down here', 'The dog sat down, here', 'dog … down,'],
  ['a space more', 'cat and hotdog', 'fox and hot dog', 'fox … hot dog'],
  ['lines', 'cat\nand\nmat', 'dog\nand\nlog', 'dog … log'],
  ['a very long word', 'cat and mat', `${LONG} and log`, `${LONG} … log`],
  ['emoji', '👍🏽 and 👨‍👩‍👧', '👍🏿 and 👩‍👧', '👍🏿 … 👩‍👧'],
  ['composed letters', 'café et thé', 'cafe\u0301s et the\u0301s', 'cafe\u0301s … the\u0301s'],
  ['right to left', 'החתול ישב על המחצלת', 'הכלב ישב על השטיח', 'הכלב … השטיח'],
  ['Japanese', '今日は天気がいいです', '明日は雨がいいです', '明日 … 雨'],
])) test(`the words between aren’t named: ${what}`, () => {
  for (const caret of [-1, now.length]) equal(added(was, now, caret), letters);
});

// Written anew, a sentence has four new words or more near each other. The author wants it back, not in pieces.
const FOUR = 'The big cat sat on mats', WELCOME = 'Welcome to the town.';
for (const [what, was, now, letters] of /** @type {[string, string, string, string][]} */ ([
  ['in three places', 'We are happy to announce our new product today',
    'Today we announce a new product for our customers', 'Today we announce a new product for our customers'],
  ['with only small words left', 'He was in the garden of the king', 'She sat by the door of a house',
    'She sat by the door of a house'],
  ['in two places', 'He came home late', 'Nobody was ever home that early', 'Nobody was ever home that early'],
  ['Norwegian', 'Han vokste opp på en gård i Nord-Norge', 'Barndommen hans var på en liten gård langt mot nord',
    'Barndommen hans var på en liten gård langt mot nord'],
  ['after another sentence', `${WELCOME} He was in the garden`, `${WELCOME} She sat by the old door`,
    'She sat by the old door'],
  ['four words, two and two', FOUR, 'The small dog sat on wet logs', 'small dog sat on wet logs'],
  ['three words: in pieces', FOUR, 'The small dog sat on logs', 'small dog … logs'],
  ['four words in one place, and none near: in pieces', 'cat on mat and then we all go to the old red house',
    'dog on log and then we all go to the big blue tall new house', 'dog … log … big blue tall new'],
])) test(`a sentence that is written anew: ${what}`, () => {
  for (const caret of [-1, now.length]) equal(added(was, now, caret), letters);
});

// None of these words is in the text. Of the letters alone nobody could tell what they were: “, … !”.
for (const [was, now, letters] of [['hello world today', 'hello, world! today', 'hello, world!'],
  ['an old window', 'an olds windows', 'olds windows'],
  ['one old window', 'one xold big windowy', 'xold big windowy']]) {
  test(`words next to each other that each got letters are named whole: ${letters}`, () => {
    equal(added(was, now), letters);
  });
}

// Nothing that is left is lost: it is in the text. And so are the words that were taken away.
const RED = 'The big cat and red mats', TAKEN = 'The cat and mats', DAY = 'sat all day on';
for (const [what, was, now, letters = ''] of /** @type {[string, string, string, string?][]} */ ([
  ['in one place', RED, 'The cat and red mats'],
  ['in two places near each other', RED, TAKEN],
  ['in two places far apart', `The big cat ${DAY} red mats`, `The cat ${DAY} mats`],
  ['in three places near each other', 'a big cat and red mat by old door', 'a cat and mat by door'],
  ['in three places', 'a b c d e f g h', 'b c d e g'],
  ['the first', 'The big cat', 'big cat'],
  ['the last', 'The big cat', 'The big'],
  ['lines', 'one\ntwo\nthree\nfour', 'two\nthree'],
  ['Japanese', '今日は天気がいいです', '今日天気です'],
  ['the end of a word', 'old windows', 'old window'],
  ['the ends of two words: those are in the text as other words', 'old cats and mats', 'old cat and mat', 'cat … mat'],
  ['and a space was put into a word', 'The hotdog stand in town is now open again',
    'The hot dog stand in town is open', 'hot dog'],
  ['and a word was written far from there', `${RED} ${DAY} it`, `${TAKEN} ${DAY} grass`, 'grass'],
])) test(`words were only taken away: ${what}`, () => {
  for (const caret of [-1, now.length]) equal(added(was, now, caret), letters);
});

// A space or a line break is no word, but the author put it in, and it is lost: the words it made are named.
const HUN = 'Hun kanikke komme idag', KAN = 'Hun kan ikke komme i dag';
for (const [what, was, now, letters] of /** @type {[string, string, string, string][]} */ ([
  ['in two words', HUN, KAN, 'kan ikke … i dag'],
  ['in one', 'The hotdog stand', 'The hot dog stand', 'hot dog'],
  ['line breaks', 'ÅpningstidMandag til fredagStengt i helgen', 'Åpningstid\nMandag til fredag\nStengt i helgen',
    'Åpningstid Mandag … fredag Stengt'],
  ['and words were taken away', 'Yesterday I said he was nowhere near the station entrance',
    'I said he was now here near the station', 'now here'],
  ['a line break between words, and words were taken away', RED, 'The\ncat and mats', 'cat and'],
  ['a tab', 'one two three four', 'two\tthree', 'two three'],
  ['a hard space', 'one two three four', 'two\u00a0three', 'two three'],
])) test(`only spaces were put in: ${what}`, () => {
  for (const caret of [-1, 0, now.length]) equal(added(was, now, caret), letters);
});

test('where words that went are told too, what stands between them is named', () => {
  equal(added(RED, TAKEN, -1, true), 'cat and');
  equal(added(HUN, KAN, -1, true), 'kan ikke … i dag');
});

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
/** “big” and “red” are taken away in the open text. @param {any} me */
function takes(me) {
  for (const [from, to] of [[16, 20], [4, 8]]) {
    me.box().setRangeText('', from, to, 'end');
    me.event('input');
  }
  equal(me.box().value, TAKEN);
}
/** Somebody else does this. @param {any} me @param {object} step */
function others(me, step) {
  me.editor.accept = null;
  ok(me.editor.apply(step, 'Changed'));
}
const GONE = { op: 'remove-block', id: 'p1' }, LOST = '“dog … logs”';
const page = (words = CAT) => Object.entries({ h1: 'Draft', p1: words })
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

test('an app takes its time, and the text is deleted: “sat on” isn’t named, and Undo brings it back', async (t) => {
  const me = await slow(t, page('The'));
  await me.open('p1');
  await me.type(' cat sat on mats');
  await me.key('Escape');
  await writes(me);
  me.editor.addEventListener('bp-agility:ops', () => others(me, GONE), { once: true });
  await me.all();
  await later(60);
  const said = [`Not written: ${LOST}. The text was no longer open.`];
  deepEqual([me.words(), bar(me)], [['Draft'], said]);
  me.undo();
  await later(60);
  deepEqual([me.words(), bar(me)], [['Draft', CAT], said]);
});

test('words are only taken away as an app takes its time, and the text is deleted: none is named', async (t) => {
  const me = await slow(t, page('The'));
  await me.open('p1');
  await me.type(RED.slice(3));
  await me.key('Escape');
  takes(me);
  me.editor.addEventListener('bp-agility:ops', () => others(me, GONE), { once: true });
  await me.all();
  await later(60);
  deepEqual([me.words(), bar(me)], [['Draft'], []]);
  me.undo();
  await later(60);
  deepEqual([me.words(), bar(me)], [['Draft', RED], []]);
});

test('only spaces are put in as an app takes its time, and the text is deleted: the words are named', async (t) => {
  const me = await slow(t, page('Hun'));
  await me.open('p1');
  await me.type(HUN.slice(3));
  await me.key('Escape');
  for (const at of [19, 7]) {
    me.box().setRangeText(' ', at, at, 'end');
    me.event('input');
  }
  equal(me.box().value, KAN);
  me.editor.addEventListener('bp-agility:ops', () => others(me, GONE), { once: true });
  await me.all();
  await later(60);
  const said = ['Not written: “kan ikke … i dag”. The text was no longer open.'];
  deepEqual([me.words(), bar(me)], [['Draft'], said]);
  me.undo();
  await later(60);
  deepEqual([me.words(), bar(me)], [['Draft', HUN], said]);
});

test('an app says no to words taken away in two places, and the text goes: those between are named', async (t) => {
  const me = await slow(t, page(RED));
  await me.open('p1');
  takes(me);
  await me.key('Escape');
  me.fail('no');
  for (let i = 0; i < 5 && me.waiting(); i++) { await me.answer(); await later(); }
  me.fail('');
  others(me, GONE);
  await later(60);
  deepEqual(bar(me), ['Not saved: “cat and”. The text it was in is gone.']);
});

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
