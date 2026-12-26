// Somebody else changes the line that was sent just as the yes comes, or the app stores it otherwise. What the author wrote
// below it in the wait stands, and so does what they wrote in it (row 47 in docs/FAULTS.md).
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { changes, escaped, PAGES } from '../test-support/letters-below.mjs';
import { later, slow } from '../test-support/slow-app.mjs';

const RED = 'Old boats. Red nets.', HOME = 'Go home.';
/** @param {any} me a paste from the menu */
const paste = async (me, /** @type {string} */ words) => {
  me.box().setRangeText(words, me.box().selectionStart, me.box().selectionEnd, 'end');
  me.event('input');
};
/** Takes the end of the line that was sent away. @param {any} me */
const cutEnd = async (me, line = RED, from = 10) => { me.click(line, from, line.length); await me.press('Backspace'); };
/** The line that was sent, what somebody else makes of it, what the author does in the wait, and what stands then.
 * @type {[string, string, string, (me: any) => any, string[]][]} */
const MOVED = [
  ['the last sentence moved down', RED, 'Theirs', async (me) => {
    await me.type(HOME); await cutEnd(me); me.click(HOME); await paste(me, ' Red nets.');
  }, ['Theirs', 'Go home. Red nets.']],
  ['the same, and the app stores it otherwise', RED, 'Old boats — Red nets.', async (me) => {
    await me.type(HOME); await cutEnd(me); me.click(HOME); await paste(me, ' Red nets.');
  }, ['Old boats — Red nets.', 'Go home. Red nets.']],
  ['the last sentence taken out', RED, 'Theirs', async (me) => { await me.type(HOME); await cutEnd(me); },
    ['Theirs', HOME]],
  ['a word with the same end taken out', 'red nets', 'Theirs', async (me) => {
    await me.type('boats'); await cutEnd(me, 'red nets', 4);
  }, ['Theirs', 'boats']],
  ['a letter written over another', 'red nets', 'Theirs', async (me) => {
    await me.type('boats'); me.click('red nets', 5, 6); await me.type('a');
  }, ['Theirsa', 'boats']],
  ['a word written over one with the same end', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4, 8); await me.type('boats');
  }, ['Theirsboats', 'xy']],
  ['a word written over one with the same start', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4, 8);
    me.event('beforeinput'); // a browser says so first
    await me.type('new');
  }, ['Theirsnew', 'xy']],
  ['the line split, and a word written over the last one', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4); await me.enter(); me.click('nets', 0, 4); await me.type('boats');
  }, ['Theirs', 'boats', 'xy']],
  ['a letter written and taken away, and one of the old ones', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 5); await me.type('z'); await me.press('Backspace');
    me.click('red nets'); await me.press('Backspace');
  }, ['Theirs', 'xy']],
  ['the same words written again, and more', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4, 8); await me.type('nets too');
  }, ['Theirs too', 'xy']],
  ['the line changed, and a line break in it too', RED, 'Theirs', async (me) => {
    await me.type(HOME); me.click(RED, 10); await me.enter(); await me.type('w'); me.click(HOME);
    await paste(me, ' Red nets.');
  }, ['Theirs', 'w', 'Go home. Red nets.']],
  ['two lines below, the upper one split', RED, 'Theirs', async (me) => {
    await me.type(HOME); await cutEnd(me); me.click(HOME, 3); await me.enter(); me.click('home.');
    await paste(me, ' Red nets.');
  }, ['Theirs', 'Go', 'home. Red nets.']],
  ['Enter at the end of the line again', RED, 'Theirs', async (me) => {
    await me.type(HOME); await cutEnd(me); me.click('Old boats.'); await me.enter(); await me.type('Red nets.');
  }, ['Theirs', 'Red nets.', HOME]],
  ['a composed letter in the line', RED, 'Theirs', async (me) => {
    await me.type(HOME); await cutEnd(me); me.event('compositionstart'); await paste(me, '´');
    me.click('´', 0, 1);
    await paste(me, 'é'); me.event('compositionend');
  }, ['Theirsé', HOME]],
  ['marked over the line break, which stays', RED, 'Theirs', async (me) => {
    await me.type(HOME); await cutEnd(me);
    const at = me.box().value.indexOf(HOME);
    me.box().setSelectionRange(at - 2, at + 2); await me.press('Backspace');
  }, ['Theirs', HOME]],
  ['a change in the line taken back, as by the browser’s own Undo', RED, 'Theirs', async (me) => {
    await me.type(HOME); await cutEnd(me); await paste(me, ' Red nets.'); await cutEnd(me);
  }, ['Theirs', HOME]]];

/** @type {[string, (t: any, line: string) => Promise<any>, string[]][]} the line stands last below a heading that was
 * refused, or alone in a paragraph */
const WHERE = [['below a heading', async (t, line) => {
  const me = await escaped(t, PAGES[0][1]);
  await me.no();
  me.click('red nets', 0, 8);
  await paste(me, line);
  me.box().setSelectionRange(10, 10);
  await me.key('Escape');
  return me;
}, ['Nets!', 'old boats']], ['a paragraph alone', async (t, line) => {
  const me = await escaped(t, PAGES[0][1]);
  await me.sent();
  await me.open('p1');
  me.box().setSelectionRange(0, me.box().value.length);
  await paste(me, line);
  await me.key('Escape');
  await me.press('Enter');
  return me;
}, ['Nets!', 'old boats', 'red nets']]];
for (const [where, start, over] of WHERE) for (const [how, line, now, write, lines] of MOVED) {
  test(`${where}, changed as the yes comes: ${how}`, async (t) => {
    const me = await start(t, line);
    await write(me);
    changes(me.editor, line, now);
    await me.answer();
    await later();
    const left = await me.sent();
    deepEqual(left.slice(over.length, over.length + lines.length), lines, JSON.stringify(left));
  });
}

test('the last line changed first, then Enter and words below: these stand too', async (t) => {
  for (const [line, from, below] of /** @type {[string, number, string][]} */ ([[RED, 10, HOME],
    ['red nets', 4, 'boats']])) {
    const me = await WHERE[0][1](t, line);
    await cutEnd(me, line, from);
    await me.enter();
    await me.type(below);
    changes(me.editor, line, 'Theirs');
    await me.answer();
    await later();
    deepEqual((await me.sent()).slice(2, 4), ['Theirs', below]);
  }
});

test('a heading alone, changed as the yes comes: what is written below it stands', async (t) => {
  const me = await slow(t, PAGES[1][1]);
  await me.open('h1');
  me.box().setRangeText('Red nets!', 0, 4, 'end');
  me.event('input');
  await me.key('Escape');
  await me.press('Enter');
  await me.type('Go home!');
  me.box().setSelectionRange(3, 9);
  await me.press('Backspace');
  changes(me.editor, 'Red nets!', 'Theirs');
  await me.answer();
  await later();
  for (let i = 0; i < 4; i++) { await me.all(); if (me.boxes().length) await me.key('Escape'); }
  deepEqual(me.texts().slice(0, 2), ['Theirs', 'Go home!']);
});
