// Letters that had nowhere to go: the bar names those letters, and none that were stored. (late-letters-lost.test has
// how long it stands.) Without a browser: how much of it has room is in src/chrome/said-under-row.test.mjs.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import test from 'node:test';
import { added } from '../src/canvas/changed-words.js';
import { later, slow } from '../test-support/slow-app.mjs';

/** What the bar says of letters that were not written. @param {any} me */
const named = (me) => [...me.editor.querySelectorAll('[data-slot=agility-said-line] > div')]
  .filter((/** @type {HTMLElement} */ each) => !each.closest('[hidden]'))
  .map((/** @type {HTMLElement} */ each) => each.textContent.trim()).filter((said) => /^Not written/.test(said));
const lost = (/** @type {string} */ letters) => [`Not written: “${letters}”. The text was no longer open.`];
const IN = 'By the window';

/** `words` are on their way, Escape is pressed, `writes` is done, and the text is deleted as the yes comes.
 * @param {any} t @param {(me: any) => Promise<void>} writes */
async function goes(t, writes, words = IN) {
  const blocks = [['h1', 'Draft'], ['p1', words.slice(0, 2)]];
  const me = await slow(t, blocks.map(([id, text]) => ({ id, type: 'paragraph', text })));
  await me.open('p1');
  await me.type(words.slice(2));
  await me.key('Escape');
  await writes(me);
  me.editor.addEventListener('bp-agility:ops', () => {
    me.editor.accept = null;
    ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
  }, { once: true });
  await me.all();
  await later(60);
  deepEqual([me.words(), me.boxes()], [['Draft'], []]);
  return me;
}
/** Letters at `from` to `to`. @param {any} me */
async function put(me, /** @type {string} */ letters, from = 0, to = from) {
  me.box().setSelectionRange(from, to);
  await me.type(letters);
}

for (const [what, writes, letters] of /** @type {[string, (me: any) => Promise<void>, string][]} */ ([
  ['last', (me) => me.type('DawnLate'), 'DawnLate'],
  ['first', (me) => put(me, 'Bx'), 'Bx'],
  ['in the middle', (me) => put(me, 'old ', 7), 'old'],
  ['over some words', (me) => put(me, 'a', 3, 6), 'a'],
])) {
  test(`letters written ${what} in a text that is deleted: only they are named, after Undo and Redo too`, async (t) => {
    const me = await goes(t, writes);
    deepEqual(named(me), lost(letters));
    doesNotMatch(named(me).join(), /By the/);
    for (const [step, words] of /** @type {const} */ ([['undo', ['Draft', IN]], ['redo', ['Draft']]])) {
      me[step]();
      await later(60);
      deepEqual([me.words(), named(me)], [words, lost(letters)], step);
    }
  });
}

for (const [what, writes] of /** @type {[string, (me: any) => Promise<void>][]} */ ([
  ['a space', (me) => me.type(' ')], ['words taken away', async (me) => {
    me.box().setRangeText('', 3, 7, 'end');
    me.event('input');
  }]])) {
  test(`only ${what}: no letter is named, but one that is typed after Undo is`, async (t) => {
    const me = await goes(t, writes);
    deepEqual(named(me), []);
    me.undo();
    await later(60);
    await me.key('e');
    match(me.said(), /“e” was not written: no text is open/);
    deepEqual(me.words(), ['Draft', IN]);
  });
}

test('what is new is named in whole characters, on one line', () => {
  for (const [was, now, caret, letters] of /** @type {[string, string, number, string][]} */ ([
    ['👍', '👎👍', 2, '👎'], ['👍', '👎', 2, '👎'], ['👍', '👎👍', 4, '👎'], ['paragraph', 'paxparagraph', 3, 'pax'],
    ['', 'one\ntwo ', 8, 'one two'], ['cafe', 'cafe\u0301', 5, 'e\u0301'], ['one two', 'one', 3, ''], ['a', 'a', 1, ''],
  ])) equal(added(was, now, caret), letters, now);
});

for (const [what, was, now, letters] of /** @type {[string, string, string, string][]} */ ([
  ['Japanese, a word written over', '今日は天気がいいです', '今日は電車がいいです', '電車'],
  ['Japanese, two places', '今日は天気がいいです', '今日は電車がいいですよ', '電車 … よ'],
  ['Japanese, one word for several', '今日は天気がいいです。明日も', '今日は雨です。明日も', '雨'],
  ['Chinese', '我喜欢喝咖啡', '我喜欢喝牛奶', '牛奶'],
  ['Thai', 'ฉันชอบกินข้าว', 'ฉันชอบกินปลา', 'ปลา'],
  ['English and Japanese', 'Hello 今日は天気がいいです', 'Hello 今日は電車がいいです', '電車'],
])) test(`a word in a text without spaces is named by itself: ${what}`, () => {
  for (const caret of [-1, 0, now.length]) equal(added(was, now, caret), letters);
});

test('a word written over in a text without spaces, which is deleted: only that word is named', async (t) => {
  deepEqual(named(await goes(t, (me) => put(me, '電車', 3, 5), '今日は天気がいいです')), lost('電車'));
});
