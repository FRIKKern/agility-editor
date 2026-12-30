// Somebody else changes the line that was sent just as the yes comes, or the app stores it otherwise. What the author
// wrote below it in the wait stands, and what they wrote in it is whole, first in the last line (row 47 in
// docs/FAULTS.md).
import { deepEqual, match } from 'node:assert/strict';
import { test } from 'node:test';
import { changes, escaped, FIRST, PAGES } from '../test-support/letters-below.mjs';
import { later, slow, view } from '../test-support/slow-app.mjs';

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
  }, ['Theirs', 'aboats']],
  ['a word written over one with the same end', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4, 8); await me.type('boats');
  }, ['Theirs', 'boatsxy']],
  ['a word written over one with the same start', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4, 8);
    me.event('beforeinput'); // a browser says so first
    await me.type('new');
  }, ['Theirs', 'newxy']],
  ['the same, where the browser doesn’t say so first', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4, 8); await me.type('new nets');
  }, ['Theirs', 'new netsxy']],
  ['Enter last in the line, and a letter', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets'); await me.enter(); await me.type('z');
  }, ['Theirs', 'z', 'xy']],
  ['the line split, and a word written over the last one', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4); await me.enter(); me.click('nets', 0, 4); await me.type('boats');
  }, ['Theirs', 'boatsxy']],
  ['a letter written and taken away, and one of the old ones', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 5); await me.type('z');
    deepEqual(me.box().value.split('\n').slice(-2), ['red nzets', 'xy']);
    await me.press('Backspace');
    me.click('red nets'); await me.press('Backspace');
    deepEqual(me.box().value.split('\n').slice(-2), ['red net', 'xy']);
  }, ['Theirs', 'xy']],
  ['the same words written again, and more', 'red nets', 'Theirs', async (me) => {
    await me.type('xy'); me.click('red nets', 4, 8); me.event('beforeinput'); await me.type('nets too');
  }, ['Theirs', 'nets tooxy']],
  ['the line changed, and a line break in it too', RED, 'Theirs', async (me) => {
    await me.type(HOME); me.click(RED, 10); await me.enter(); await me.type('w'); me.click(HOME);
    await paste(me, ' Red nets.');
  }, ['Theirs', 'wGo home. Red nets.']],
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
  }, ['Theirs', 'éGo home.']],
  ['marked over the line break, which stays', RED, 'Theirs', async (me) => {
    await me.type(HOME); await cutEnd(me);
    const at = me.box().value.indexOf(HOME);
    me.box().setSelectionRange(at - 2, at + 2); await me.press('Backspace');
  }, ['Theirs', HOME]],
  ['a change in the line taken back, as by the browser’s own Undo', RED, 'Theirs', async (me) => {
    await me.type(HOME); await cutEnd(me); await paste(me, ' Red nets.'); await cutEnd(me);
  }, ['Theirs', HOME]]];

/** @type {[string, (t: any, line: string) => Promise<any>, string[], string[]][]} the line stands last below a heading
 * that was refused, or alone in a paragraph, and the words over it and under */
const WHERE = [['below a heading', async (t, line) => {
  const me = await escaped(t, PAGES[0][1]);
  await me.no();
  me.click('red nets', 0, 8);
  await paste(me, line);
  me.box().setSelectionRange(10, 10);
  await me.key('Escape');
  return me;
}, ['Nets!', 'old boats'], [FIRST]], ['a paragraph alone', async (t, line) => {
  const me = await escaped(t, PAGES[0][1]);
  await me.sent();
  await me.open('p1');
  me.box().setSelectionRange(0, me.box().value.length);
  await paste(me, line);
  await me.key('Escape');
  await me.press('Enter');
  return me;
}, ['Nets!', 'old boats', 'red nets'], []]];
for (const [where, start, over, after] of WHERE) for (const [how, line, now, write, lines] of MOVED) {
  test(`${where}, changed as the yes comes: ${how}`, async (t) => {
    const me = await start(t, line);
    await write(me);
    changes(me.editor, line, now);
    await me.answer();
    await later();
    const left = await me.sent();
    deepEqual(left, [...over, ...lines, ...after]);
  });
}

/** What is put in the line, and what stands in the box as the yes comes, with the caret after it.
 * @type {[string, string][]} */
const PUT = [['red nets', 'new '], ['red 🐶', '🐱'], ['red e\u0301', 'e\u0300']];
for (const [where, start] of WHERE) test(`${where}: what is put in before the last word is whole`, async (t) => {
  for (const [line, letters] of PUT) {
    const me = await start(t, line);
    await me.type('xy');
    me.click(line, 4);
    await paste(me, letters);
    changes(me.editor, line, 'Theirs');
    await me.answer();
    await later();
    deepEqual([me.boxes(), me.box().selectionStart], [[`Theirs\n${letters}xy`], 7 + letters.length]);
  }
});

/** The last letter of the line is marked, and what is written over it begins with the same one: that doesn't change what
 * stands there. @type {[string, string][]} */
const SAME = [['buy a', 'another'], ['and I', 'I’ll'], ['red e', 'e\u0301']];
for (const [where, start] of WHERE) test(`${where}: a word over its own first letter is whole`, async (t) => {
  for (const [line, letters] of SAME) for (const now of ['Theirs', line.replace(' ', '  '), line]) {
    const me = await start(t, line);
    await me.type('xy');
    me.click(line, line.length - 1, line.length);
    for (const letter of letters) {
      await me.key(letter);
      me.event('beforeinput');
      await paste(me, letter);
    }
    if (now !== line) changes(me.editor, line, now);
    await me.answer();
    await later();
    const own = `${line.slice(0, -1)}${letters}`;
    deepEqual([me.boxes(), me.box().selectionStart], now === line ? [[`${own}\nxy`], own.length]
      : [[`${now}\n${letters}xy`], now.length + 1 + letters.length]);
  }
});

/** The browser's own Undo or Redo. @param {any} me @param {string} inputType @param {string} value
 * @param {number} from @param {number} to what it marks */
function history(me, inputType, value, from, to) {
  me.box().dispatchEvent(new view.InputEvent('beforeinput', { bubbles: true, inputType }));
  me.box().value = value;
  me.box().setSelectionRange(from, to);
  me.box().dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType }));
}
for (const [where, start] of WHERE) test(`${where}: Undo brings the old word back once, Redo the new one`, async (t) => {
  for (const words of ['fish', 'nets', 'nets too']) for (const redo of [false, true]) {
    const me = await start(t, 'red nets');
    await me.type('xy');
    me.click('red nets', 4, 8);
    const { value, selectionStart: from, selectionEnd: to } = me.box();
    await me.type(words);
    const after = me.box().value, caret = from + words.length;
    history(me, 'historyUndo', value, from, to);
    if (redo) history(me, 'historyRedo', after, caret, caret);
    changes(me.editor, 'red nets', 'blue nets');
    await me.answer();
    await later();
    deepEqual(me.boxes(), [`blue nets\n${redo ? words : ''}xy`], `${words}, ${redo}`);
  }
});

for (const over of [true, false]) for (const pasteBang of [false, true]) for (const pairs of [1, 2]) {
  const add = pasteBang ? 'paste !' : 'type !', pasteOver = 'paste nets! over nets';
  const steps = over ? `${add}, Undo, ${pasteOver}` : `${pasteOver}, Undo, ${add}`;
  test(`Redo after a different edit: ${steps}, Undo and Redo ${pairs === 1 ? 'once' : 'twice'}`, async (t) => {
    const theirs = over ? 'Theirs' : 'blue nets', mine = over ? 'nets!' : '!';
    for (const count of [0, pairs]) {
      const me = await escaped(t, PAGES[0][1]);
      await me.type('xy');
      const box = me.box(), was = box.value, end = was.indexOf('\nxy');
      const write = async (/** @type {boolean} */ replace) => {
        me.click('nets', replace ? 0 : 4, 4);
        if (!replace && !pasteBang) await me.key('!');
        const data = replace ? 'nets!' : '!', inputType = replace || pasteBang ? 'insertFromPaste' : 'insertText';
        box.dispatchEvent(new view.InputEvent('beforeinput', { bubbles: true, inputType, data }));
        box.setRangeText(data, box.selectionStart, box.selectionEnd, 'end');
        box.dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType, data }));
      };
      await write(!over);
      history(me, 'historyUndo', was, over ? end : end - 4, end);
      await write(over);
      const after = box.value;
      deepEqual(after, was.replace('nets', 'nets!'));
      for (let i = 0; i < count; i++) {
        history(me, 'historyUndo', was, over ? end - 4 : end, end);
        history(me, 'historyRedo', after, end + 1, end + 1);
      }
      changes(me.editor, 'red nets', theirs);
      await me.answer();
      await later();
      const at = theirs.length + 1 + mine.length;
      deepEqual([me.boxes(), me.box().selectionStart, me.box().selectionEnd, await me.sent()],
        [[`${theirs}\n${mine}xy`], at, at, ['Nets!', 'old boats', theirs, `${mine}xy`, FIRST]], `pairs: ${count}`);
    }
  });
}

test('the words above were not changed: the bar says it waits only while another answer is due', async (t) => {
  for (const waiting of [true, false]) {
    const me = await escaped(t, PAGES[0][1]);
    await me.type('xy');
    await me.enter();
    await me.type('uv');
    me.click('nets', 0, 4);
    await me.press('Backspace');
    me.click(waiting ? 'uv' : 'xy', 1);
    changes(me.editor, 'red nets', 'Theirs');
    await me.answer();
    await later();
    deepEqual(me.waiting(), Number(waiting));
    const note = me.editor.querySelector('[data-slot=agility-said-line] [data-slot=agility-key-note]');
    const words = 'Letters are kept, but that did nothing to the words above.';
    const expected = waiting ? `The page waits for an answer. ${words}` : words;
    deepEqual([note.closest('[hidden]'), note.dataset.said ?? note.textContent, note.textContent],
      [null, expected, expected]);
    deepEqual(me.said().includes('The page waits for an answer.'), waiting);
    await me.all();
  }
});

test('a word taken out of the line that isn’t out of theirs: that is said', async (t) => {
  const me = await WHERE[0][1](t, 'red nets');
  await me.type('xy');
  me.click('red nets', 4, 8);
  await me.press('Backspace');
  changes(me.editor, 'red nets', 'Theirs');
  await me.answer();
  await later();
  match(me.said(), /did nothing to the words above/);
});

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
