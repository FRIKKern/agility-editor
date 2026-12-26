// An app says no late to a title, a heading or a caption with lines written below it. Enter in one of those lines
// splits it, as it does in a paragraph, and writing goes on in the second half (row 47 in docs/FAULTS.md).
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { later, slow } from '../test-support/slow-app.mjs';

const FIRST = 'The first boats go out.';
const TITLE = { id: 'h1', type: 'heading', level: 1, heading: 'Nets' };
const BODY = { id: 'p1', type: 'paragraph', text: FIRST };
const PIER = { id: 'h1', type: 'figure', src: 'https://a.example/a.png', alt: 'A pier', caption: 'Nets' };
/** A letter is composed, `forms` one after the other. As in Safari, each is in the text before its key (229) is sent.
 * @param {any} me @param {string[]} forms */
async function composed(me, forms) {
  const box = me.box(), at = box.selectionStart;
  me.event('compositionstart');
  for (const [i, form] of [...forms, forms[forms.length - 1]].entries()) {
    box.setRangeText(form, at, at + (i && 1), 'end');
    me.event('input');
    if (i === forms.length) me.event('compositionend');
    await me.key('Dead', { keyCode: 229, isComposing: i < forms.length });
  }
}
/** @type {[string, any[], string[]][]} the page, and the words over the text it is about */
const PAGES = [['the title', [TITLE, BODY], []], ['a heading', [{ ...TITLE, level: 2 }, BODY], []],
  ['a caption', [{ ...TITLE, id: 'h0', heading: 'Top' }, PIER, BODY], ['Top']]];
const ALL = 'Nets!\nold boats\nred nets';

/** `Nets!`, `old boats` and `red nets`, each on a line of its own, and the app has said no.
 * @param {any} t @param {any[]} [blocks] */
async function refused(t, blocks = [TITLE, BODY]) {
  const me = await slow(t, blocks);
  const no = async () => { me.fail('no'); await me.answer(); await later(); me.fail(''); };
  /** Enter as a browser takes it: a line break, where the editor leaves it alone. */
  const enter = async () => {
    const box = me.box(), ev = await me.press('Enter');
    if (!ev.defaultPrevented && box === me.box()) await me.type('\n');
  };
  await me.open('h1');
  await me.type('!');
  for (const line of ['old boats', 'red nets']) { await enter(); await me.type(line); }
  await no();
  deepEqual(me.boxes(), [ALL]);
  return { ...me, no, enter,
    /** The caret right before `words`, or those words chosen. */
    at(/** @type {string} */ words, chosen = false) {
      const from = me.box().value.indexOf(words);
      me.box().setSelectionRange(from, from + (chosen ? words.length : 0));
    },
    /** The whole text is `value`, as after the browser's own Undo or Redo. */
    put(/** @type {string} */ value, /** @type {number} */ caret) {
      me.box().value = value;
      me.box().setSelectionRange(caret, caret);
      me.event('input');
    },
    sent: async () => { await me.key('Escape'); await me.all(); return [me.texts(), me.boxes()]; } };
}

for (const [name, blocks, over] of PAGES) {
  test(`${name}: Enter in the middle of a line splits it, and writing goes on in the second half`, async (t) => {
    for (const [words, all] of /** @type {const} */ ([
      ['nets', ['old boats', 'red ', 'new nets']], ['boats', ['old ', 'new boats', 'red nets']]])) {
      const me = await refused(t, blocks);
      me.at(words);
      await me.enter();
      equal(me.box().selectionStart, me.box().value.indexOf(words), 'the caret is first in the second half');
      await me.type('new ');
      deepEqual(me.boxes(), [['Nets!', ...all].join('\n')]);
      deepEqual(await me.sent(), [[...over, 'Nets!', ...all.map((line) => line.trim()), FIRST], []]);
    }
  });

  test(`${name}: Enter last in a line that has others below it goes on between them`, async (t) => {
    const me = await refused(t, blocks);
    me.at('\nred');
    await me.enter();
    await me.type('new');
    deepEqual(await me.sent(), [[...over, 'Nets!', 'old boats', 'new', 'red nets', FIRST], []]);
    // Nothing written there: no paragraph.
    const none = await refused(t, blocks);
    none.at('\nred');
    await none.enter();
    deepEqual(await none.sent(), [[...over, 'Nets!', 'old boats', 'red nets', FIRST], []]);
  });

  test(`${name}: Enter first in a line keeps it whole`, async (t) => {
    const me = await refused(t, blocks);
    me.at('red');
    await me.enter();
    await me.type('new ');
    deepEqual(await me.sent(), [[...over, 'Nets!', 'old boats', 'new red nets', FIRST], []]);
  });

  test(`${name}: two no’s after each other, with a split after each`, async (t) => {
    const me = await refused(t, blocks);
    me.at('nets');
    await me.enter();
    await me.key('Escape');
    await me.no();
    deepEqual(me.boxes(), ['Nets!\nold boats\nred \nnets']);
    me.at('boats');
    await me.enter();
    await me.key('Escape');
    await me.no();
    deepEqual(await me.sent(), [[...over, 'Nets!', 'old', 'boats', 'red', 'nets', FIRST], []]);
  });

  test(`${name}: Undo and Redo after the split`, async (t) => {
    const me = await refused(t, blocks), split = 'Nets!\nold boats\nred \nnets';
    me.at('nets');
    await me.enter();
    // The browser's own, in the text.
    me.put(ALL, 20);
    me.put(split, 21);
    me.put(ALL, 20);
    deepEqual(await me.sent(), [[...over, 'Nets!', 'old boats', 'red nets', FIRST], []]);
    const page = await refused(t, blocks), before = page.texts();
    page.at('nets');
    await page.enter();
    const [after] = await page.sent();
    deepEqual(after, [...over, 'Nets!', 'old boats', 'red', 'nets', FIRST]);
    page.editor.undo();
    await page.all();
    deepEqual(page.texts(), before);
    page.editor.redo();
    await page.all();
    deepEqual(page.texts(), after);
  });

  // A line that was split, and one nobody pressed Enter in.
  for (const split of [true, false]) {
    test(`${name}: letters after Escape in a line ${split ? 'that was split' : 'with others below it'
    } never go in front of the last`, async (t) => {
      const lines = split ? ['old', 'boats', 'red nets'] : ['old boats', 'red nets'];
      for (const no of [false, true]) for (const letters of ['xy', '']) {
        const me = await refused(t, blocks);
        me.at('boats');
        if (split) await me.enter();
        const { value, selectionStart } = me.box();
        await me.key('Escape');
        for (const letter of letters) await me.press(letter);
        if (no) {
          await me.no();
          // Nothing written: the caret is where it was.
          deepEqual([me.boxes(), me.box().selectionStart],
            letters ? [[`${value}\nxy`], value.length + 3] : [[value], selectionStart]);
        } else {
          await me.all();
          deepEqual(me.boxes(), letters ? ['xy'] : []);
        }
        if (me.boxes().length) await me.key('Escape');
        await me.all();
        deepEqual([me.texts(), me.boxes()], [[...over, 'Nets!', ...lines, ...letters ? [letters] : [], FIRST], []]);
      }
    });
  }

  test(`${name}: a letter composed in Safari in a line above, after Escape, goes first in the last`, async (t) => {
    // The app says yes, or no, or has said no to nothing: then only to the first step has it said yes.
    for (const answer of ['yes', 'no', 'no refusal']) for (const forms of [['é'], ['´', 'é'], ['k', 'か']]) {
      const me = answer === 'no refusal' ? await slow(t, blocks) : await refused(t, blocks);
      if (answer === 'no refusal') {
        await me.open('h1');
        await me.type('!');
        for (const line of ['old boats', 'red nets']) { await me.press('Enter'); await me.type(line); }
      }
      await me.key('Escape');
      if (answer === 'no refusal') { await me.answer(); await later(); }
      me.event('pointerdown');
      const at = me.box().value.indexOf('boats'), last = `${forms[forms.length - 1]}red nets`;
      me.box().setSelectionRange(at, at);
      await composed(me, forms);
      if (answer === 'no') {
        me.fail('no');
        await me.answer();
        await later();
        me.fail('');
        deepEqual(me.boxes(), [`Nets!\nold boats\n${last}`]);
      } else await me.all();
      if (me.boxes().length) await me.key('Escape');
      await me.all();
      deepEqual([me.texts(), me.boxes()], [[...over, 'Nets!', 'old boats', last, FIRST], []], `${answer}, ${forms}`);
    }
  });

  // As before.
  test(`${name}: after Escape in a line above, letters go in the last one where the author goes to it`, async (t) => {
    for (const [how, at] of /** @type {const} */ ([['a press', 0], ['a press', 8], ['an arrow', 8]])) {
      const me = await refused(t, blocks);
      me.at('boats');
      await me.key('Escape');
      const box = me.box(), place = box.value.indexOf('red nets') + at;
      if (how === 'a press') me.event('pointerdown');
      box.setSelectionRange(place, place);
      if (how === 'an arrow') await me.press('End');
      for (const letter of 'xy') await me.press(letter);
      await me.all();
      deepEqual(await me.sent(), [[...over, 'Nets!', 'old boats', at ? 'red netsxy' : 'xyred nets', FIRST], []]);
    }
  });

  test(`${name}: Enter last in the text, in its first line, or with words chosen sends it all`, async (t) => {
    for (const [words, chosen] of /** @type {const} */ ([['', false], ['ts!', false], ['boats', true]])) {
      const me = await refused(t, blocks);
      if (words) me.at(words, chosen);
      await me.enter();
      await me.type('new');
      await me.all();
      deepEqual([me.texts(), me.boxes()], [[...over, 'Nets!', 'old boats', 'red nets', FIRST], ['new']]);
      deepEqual(await me.sent(), [[...over, 'Nets!', 'old boats', 'red nets', 'new', FIRST], []]);
    }
  });
}

test('a letter is being composed: Enter belongs to it', async (t) => {
  const me = await refused(t);
  me.at('nets');
  me.event('compositionstart');
  await me.type('é');
  await me.press('Enter', { isComposing: true });
  me.event('compositionend');
  deepEqual(me.boxes(), ['Nets!\nold boats\nred énets']);
  await me.enter();
  deepEqual(await me.sent(), [['Nets!', 'old boats', 'red é', 'nets', FIRST], []]);
});

test('a caption with lines below it: the bar names the key that sends it wherever the caret is', async (t) => {
  const me = await refused(t, PAGES[2][1]);
  match(me.said(), /Press Esc( in the text)? to retry\./);
});

test('random splits and letters: all of them are there, as they were written', async (t) => {
  let seed = 47;
  const next = (/** @type {number} */ below) => (seed = (seed * 48271) % 2147483647) % below;
  for (let round = 0; round < 40; round++) {
    const me = await refused(t, PAGES[round % 3][1]), over = PAGES[round % 3][2];
    let want = ALL;
    for (let step = 0; step < 6; step++) {
      // Not last in the text, nor in the heading: there Enter sends it.
      const at = 6 + next(want.length - 6), add = next(2) ? '\n' : 'xyzåé'[next(5)];
      me.box().setSelectionRange(at, at);
      await (add === '\n' ? me.enter() : me.type(add));
      want = want.slice(0, at) + add + want.slice(at);
      deepEqual([me.boxes(), me.box().selectionStart], [[want], at + 1]);
      if (!next(4)) { await me.key('Escape'); await me.no(); }
    }
    const lines = want.split('\n').map((line) => line.trim()).filter(Boolean);
    deepEqual(await me.sent(), [[...over, ...lines, FIRST], []], `round ${round}`);
  }
});
