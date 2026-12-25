// What the bar says of lost letters is exact: the author can write them again from the sentence. It names what they
// wrote and not what stands between or was stored before, and it doesn't say that a text is gone when Undo has brought
// it back. It never names too little. Without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { added } from '../src/canvas/changed-words.js';
import { open as clicks } from '../test-support/clicks-out.mjs';
import { later, slow } from '../test-support/slow-app.mjs';

const IN = 'By the window', GONE = 'The text it was in is gone.', CLOSED = 'The text was no longer open.';

for (const [what, was, now, letters] of /** @type {[string, string, string, string][]} */ ([
  ['two places', IN, 'AxBy the old window', 'Ax … old'],
  ['two places, last in a word', IN, 'AxBy the windowy', 'Ax … y'],
  ['three places', 'one two three', 'one 1 two 2 three 3', '1 … 2 … 3'],
  ['one of two equal letters: the whole word', IN, 'BxBy the windowy', 'BxBy … y'],
  ['two places in one word', IN, 'By the wixndyow', 'wixndyow'],
  ['a word written over from its end', IN, 'By the winter', 'winter'],
  ['a word written over from its front', IN, 'By the shadow', 'shadow'],
  ['a word written over in the middle', IN, 'By the willow', 'willow'],
  ['æøå', 'På brygga sto båten', 'På brygga sto bøyen', 'bøyen'],
  ['æøå in two places', 'På brygga sto båten', 'Så På brygga sto den blå båten', 'Så … den blå'],
  ['emoji that begin alike, twice, and a word between', '👍 a b', '👎👍 a b👎', '👎 … 👎'],
  ['the same in words next to each other: both words', '👍 a', '👎👍 a👎', '👎👍 a👎'],
  ['a skin tone', 'Hi 👍🏽 all', 'Hi 👍🏿 all', '👍🏿'],
  ['a family and an accent of its own', 'one 👩‍👧 two', '👎one 👩‍👧 two e\u0301!', '👎 … e\u0301!'],
  ['the same letters twice', 'no yes no', 'no no yes no no', 'no … no'],
  ['two words written over', 'The cat sat on the mat today', 'The dog sat on the log today', 'dog … log'],
  ['two words written over, near each other: nobody can tell, so all of it', 'The cat sat on mats',
    'The dog sat on logs', 'dog sat on logs'],
  ['a word that went and one that came', 'one two three four five', 'two three four five six', 'six'],
  ['only a word that went', 'one two three', 'one three', ''],
  ['words that went at both ends: as before', 'one two three four five', 'two three four', 'two three four'],
  ['lines', 'one\ntwo', 'one 1\ntwo\n2', '1 … 2'],
])) test(`named: ${what}`, () => equal(added(was, now), letters));

test('a very long text is still named, from the first change to the last', () => {
  const words = Array.from({ length: 1200 }, (_, i) => `w${i}`), was = words.join(' ');
  equal(added(was, `x ${was} y`), `x ${was} y`);
});

/** `text` without `pieces`, in every way they can be found there in order. @param {string} text
 * @param {string[]} pieces @returns {Generator<string>} */
function* without(text, [piece, ...others]) {
  if (piece === undefined) { yield text; return; }
  for (let at = text.indexOf(piece); at >= 0; at = text.indexOf(piece, at + 1)) {
    for (const rest of without(text.slice(at + piece.length), others)) yield text.slice(0, at) + rest;
  }
}
/** Whether every letter that isn't named stands in `was`, in the same order. @param {string} was @param {string} now
 * @param {string} named */
const enough = (was, now, named) => [...without(now, named ? named.split(' … ') : [])].some((rest) => {
  const stored = [...was.replace(/\s/g, '')];
  let at = 0;
  return [...rest.replace(/\s/g, '')].every((letter) => (at = stored.indexOf(letter, at) + 1) > 0);
});

test('never too little: every letter that isn’t named is stored, whatever is written over', () => {
  ok(!enough(IN, 'By the winter', 'ter … old'), 'the check fails when a piece isn’t there');
  ok(!enough(IN, 'By the old winter', 'winter'), 'and when a word is left out');
  let seed = 7;
  const pick = (/** @type {number} */ n) => (seed = (seed * 48271) % 2147483647) % n;
  const some = ['a', 'b', 'no', 'on', 'å', 'æø', '👍', '👎', '👍🏽', 'e\u0301', 'e', 'window', 'winter', '天気がいい', '電車'];
  const words = (/** @type {number} */ n) => Array.from({ length: n }, () => some[pick(some.length)]).join(' ');
  for (let run = 0; run < 3000; run++) {
    const was = words(1 + pick(8));
    let now = was, caret = 0;
    for (let i = pick(3); i >= 0; i--) {
      // Between whole letters, as an author marks them.
      const letters = [...new Intl.Segmenter('und').segment(now)].map(({ index }) => index).concat(now.length);
      const [from, to] = [pick(letters.length), pick(letters.length)].sort((a, b) => a - b).map((at) => letters[at]);
      const put = words(pick(3)) + (pick(2) ? ' ' : '');
      now = now.slice(0, from) + put + now.slice(to);
      caret = from + put.length;
    }
    now = now.replace(/\s+/g, ' ');
    for (const at of [-1, Math.min(caret, now.length)]) {
      const named = added(was, now, at);
      ok(enough(was, now, named), JSON.stringify({ was, now, at, named }));
    }
  }
});

/** What can be seen in the bar, each message by itself. @param {any} me @returns {string[]} */
const bar = (me) => [...me.editor.querySelectorAll('[data-slot=agility-said-line] > div')]
  .filter((/** @type {HTMLElement} */ at) => !at.closest('[hidden]'))
  .map((/** @type {HTMLElement} */ at) => at.textContent.trim()).filter((said) => /^Not (written|saved): /.test(said));
/** @param {any} me @param {string} letters @param {number} from @param {number} [to] */
async function put(me, letters, from, to = from) {
  me.box().setSelectionRange(from, to);
  await me.type(letters);
}
/** Somebody else deletes the text, and nobody is asked any more. @param {any} me @param {string} id */
function removes(me, id) {
  me.editor.accept = null;
  ok(me.editor.apply({ op: 'remove-block', id }, 'Deleted'));
}

for (const [what, writes, letters] of /** @type {[string, (me: any) => Promise<void>, string][]} */ ([
  ['in two places', async (me) => { await put(me, 'Ax', 0); await put(me, 'old ', 9); }, 'Ax … old'],
  ['over a word', (me) => put(me, 'winter', 7, 13), 'winter'],
  ['over the end of a word, with an emoji', (me) => put(me, 'k👍', 10, 13), 'wink👍'],
])) test(`letters written ${what} while an app takes its time, in a text that is deleted`, async (t) => {
  const me = await slow(t, [['h1', 'Draft'], ['p1', 'By']].map(([id, text]) => ({ id, type: 'paragraph', text })));
  await me.open('p1');
  await me.type(' the window');
  await me.key('Escape');
  await writes(me);
  me.editor.addEventListener('bp-agility:ops', () => removes(me, 'p1'), { once: true });
  await me.all();
  await later(60);
  deepEqual([me.words(), bar(me)], [['Draft'], [`Not written: “${letters}”. ${CLOSED}`]]);
  for (const [step, words] of /** @type {const} */ ([['undo', ['Draft', IN]], ['redo', ['Draft']]])) {
    me[step]();
    await later(60);
    deepEqual([me.words(), bar(me)], [words, [`Not written: “${letters}”. ${CLOSED}`]], step);
  }
});

/** p1 is written in, and the app says no. @param {any} t @param {(me: any) => Promise<void>} writes */
async function refused(t, writes) {
  const me = await slow(t);
  await me.open('p1');
  await writes(me);
  await me.key('Escape');
  me.fail('no');
  for (let i = 0; i < 5 && me.waiting(); i++) { await me.answer(); await later(); }
  me.fail('');
  equal(me.waiting(), 0, 'nothing is asked any more');
  return me;
}
const STORED = ['Draft', 'Another paragraph'];

for (const [what, writes, letters] of /** @type {[string, (me: any) => Promise<void>, string][]} */ ([
  ['a letter last', (me) => me.type('!'), '!'],
  ['two places', async (me) => { await put(me, 'Ox ', 0); await put(me, '!', 20); }, 'Ox … !'],
  ['a word written over, with an emoji', (me) => put(me, '👍 passage', 8, 17), '👍 passage'],
  ['the end of a word written over, æøå', (me) => put(me, 'åde', 12, 17), 'paraåde'],
  ['a word that was only taken away: all that is left', async (me) => {
    me.box().setRangeText('', 7, 17, 'end');
    me.event('input');
  }, 'Another'],
])) test(`not saved, ${what}, and the text is deleted: only that is quoted, also after Undo`, async (t) => {
  const me = await refused(t, writes);
  removes(me, 'p1');
  await later(60);
  deepEqual([me.texts(), bar(me)], [['Draft'], [`Not saved: “${letters}”. ${GONE}`]]);
  for (const [step, texts, why] of /** @type {const} */ ([['undo', STORED, CLOSED], ['redo', ['Draft'], GONE],
    ['undo', STORED, CLOSED]])) {
    me[step]();
    await later(60);
    deepEqual([me.texts(), bar(me)], [texts, [`Not saved: “${letters}”. ${why}`]], step);
  }
});

test('not saved, and Undo: the sentence goes when the words are in the page', async (t) => {
  const me = await refused(t, (at) => at.type('!'));
  removes(me, 'p1');
  await later(60);
  me.undo();
  await later(60);
  ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Another paragraph!' } }, 'Changed'));
  await later(60);
  deepEqual(bar(me), []);
});

for (const [what, blocks, why] of /** @type {[string, (all: any[]) => any[], string][]} */ ([
  ['doesn’t have the text', ([first]) => [first], GONE],
  ['has other words in it', ([first, second]) => [first, { ...second, text: 'Theirs' }], CLOSED],
])) test(`not saved, and the page that comes ${what}: no Undo brings the words back, so all are named`, async (t) => {
  const me = await refused(t, (at) => at.type('!')), { section } = me.editor;
  me.editor.section = { ...section, blocks: blocks(section.blocks) };
  await later(60);
  deepEqual(bar(me), [`Not saved: “Another paragraph!”. ${why}`]);
});

test('not saved, and somebody else changed the text before it was deleted: what theirs hasn’t got is named',
  async (t) => {
    const me = await refused(t, (at) => at.type('!'));
    me.editor.accept = null;
    ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Another text' } }, 'Changed'));
    await later(60);
    removes(me, 'p1');
    await later(60);
    deepEqual(bar(me), [`Not saved: “paragraph!”. ${GONE}`]);
  });

test('letters typed after a click, and both texts are deleted: each says for itself whether it is gone', async (t) => {
  const me = await clicks(t, ['h1', 'p1', 'p2'].map((id) => ({ id, type: 'paragraph', text: `Words of ${id}` })));
  await me.click('h1', '!');
  await me.click('p1', 'ab');
  await me.click('p2', 'c');
  await me.out();
  me.editor.addEventListener('bp-agility:ops', () => { removes(me, 'p1'); removes(me, 'p2'); }, { once: true });
  await me.end();
  const lost = 'The text it was for is gone.';
  const said = (/** @type {string} */ first, /** @type {string} */ second) =>
    `Not written: “ab”. ${first} Not written: “c”. ${second}`;
  equal(me.note(), said(lost, lost));
  for (const [step, first, second, left] of /** @type {const} */ ([['undo', lost, CLOSED, 2],
    ['undo', CLOSED, CLOSED, 3], ['redo', lost, CLOSED, 2], ['redo', lost, lost, 1]])) {
    me[step]();
    await later(60);
    deepEqual([me.texts().length, me.note()], [left, said(first, second)], step);
  }
});
