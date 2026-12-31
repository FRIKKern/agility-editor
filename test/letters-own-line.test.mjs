// An app takes its time to answer (`accept`), and the author has pressed Enter and then Escape before it does. Letters
// written on the empty line after that are a paragraph of their own, never the end of the line above, also where the
// app hasn't said no. (test/lines-stay-lines.test.mjs has the no.)
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const LAST = 'The first boats go out.';
const BODY = { id: 'p1', type: 'paragraph', text: LAST };
const TITLE = { id: 'h1', type: 'heading', level: 1, heading: 'Net' };
const PIER = { id: 'h1', type: 'figure', src: 'https://a.example/a.png', alt: 'A pier', caption: 'Net' };
/** @type {[string, any[], string[]][]} the page, and the words over the text it is about */
const PAGES = [['a paragraph', [{ id: 'h1', type: 'paragraph', text: 'Net' }, BODY], []],
  ['the title', [TITLE, BODY], []], ['a heading', [{ ...TITLE, level: 2 }, BODY], []],
  ['a caption', [{ ...TITLE, id: 'h0', heading: 'Top' }, PIER, BODY], ['Top']]];

/** `Nets` and `xy` on a line below it, Enter once more and Escape, all before the first answer. That one is yes, and
 * the app is asked about `xy`. @param {any} t @param {any[]} [blocks] @param {number} [enters] */
async function finished(t, blocks = PAGES[0][1], enters = 1) {
  const me = await slow(t, blocks);
  await me.open('h1');
  await me.type('s');
  await me.key('Enter');
  await me.type('xy');
  while (enters--) await me.key('Enter');
  await me.key('Escape');
  await yes(me);
  deepEqual(me.boxes(), ['xy\n']);
  return { ...me, ends: async () => { await me.key('Escape'); await me.all(); return [me.texts(), me.boxes()]; } };
}
/** @param {any} me */ async function yes(me) { await me.answer(); await later(); }
/** @param {any} me */ async function no(me) { me.fail('no'); await yes(me); me.fail(''); }

for (const [name, blocks, over] of PAGES) {
  test(`below ${name}: letters after Escape on the empty line are a text of their own`, async (t) => {
    for (const enters of [1, 4]) for (const letters of ['q', 'e\u0301👩‍💻 å']) {
      const me = await finished(t, blocks, enters);
      await me.type(letters);
      await yes(me);
      deepEqual([me.texts(), me.boxes()], [[...over, 'Nets', 'xy', LAST], [letters]]);
      deepEqual(me.box().selectionStart, letters.length);
      await me.type('!');
      deepEqual(await me.ends(), [[...over, 'Nets', 'xy', `${letters}!`, LAST], []]);
    }
  });

  test(`${name}: the same right below it, when letters came after a first Escape`, async (t) => {
    const me = await slow(t, blocks);
    await me.open('h1');
    await me.type('s');
    await me.key('Escape');
    await me.type('!');
    await me.key('Enter');
    await me.key('Escape');
    await yes(me);
    await me.type('q');
    await yes(me);
    deepEqual([me.texts(), me.boxes()], [[...over, 'Nets!', LAST], ['q']]);
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [[...over, 'Nets!', 'q', LAST], []]);
  });
}

test('Enter, Escape, or going elsewhere after the letters', async (t) => {
  for (const how of ['Enter', 'Escape', 'elsewhere']) {
    const me = await finished(t);
    await me.type('q');
    if (how === 'elsewhere') {
      const button = view.document.createElement('button');
      view.document.body.append(button);
      button.focus();
      await quiet();
    } else await me.key(how);
    if (how === 'Enter') await me.type('r');
    await me.all();
    deepEqual(me.boxes(), how === 'Enter' ? ['r'] : [], how);
    if (how === 'Enter') await me.ends();
    deepEqual(me.texts(), ['Nets', 'xy', 'q', ...(how === 'Enter' ? ['r'] : []), LAST], how);
  }
});

test('the app says no to the line above: both stay, and are sent again apart', async (t) => {
  for (const early of [true, false]) {
    const me = await finished(t);
    if (early) await me.type('q');
    await no(me);
    deepEqual([me.texts(), me.boxes()], [['Nets', LAST], [early ? 'xy\nq' : 'xy\n']]);
    if (!early) { await me.key('Escape'); await me.type('q'); await yes(me); }
    // Refused, it is one paragraph with a line break, as before.
    deepEqual(await me.ends(), [['Nets', 'xy\nq', LAST], []]);
  }
});

test('Undo and Redo take the letters alone, and the line above alone', async (t) => {
  const me = await finished(t);
  await me.type('q');
  await yes(me);
  await me.ends();
  const pages = [];
  for (const step of [me.undo, me.undo, me.redo, me.redo]) { step(); await me.all(); pages.push(me.texts()); }
  const [one, two, three] = [['Nets', LAST], ['Nets', 'xy', LAST], ['Nets', 'xy', 'q', LAST]];
  deepEqual(pages, [two, one, two, three]);
});

test('a letter is composed on the empty line as the yes comes', async (t) => {
  const me = await finished(t), box = me.box(), at = box.value.length;
  me.event('compositionstart');
  box.setRangeText('´', at, at, 'end');
  me.event('input');
  await me.answer();
  box.setRangeText('é', at, at + 1, 'end');
  me.event('input');
  me.event('compositionend');
  await later();
  await me.type('t');
  deepEqual([me.boxes(), await me.ends()], [['ét'], [['Nets', 'xy', 'ét', LAST], []]]);
});

test('the letter is taken away again: the next one is on the empty line too', async (t) => {
  const me = await finished(t);
  await me.type('q');
  await me.press('Backspace');
  await me.press('Backspace');
  await me.type('r');
  await yes(me);
  deepEqual([me.boxes(), await me.ends()], [['r'], [['Nets', 'xy', 'r', LAST], []]]);
});

test('pressed in the text again without a letter: writing goes on in the line that was pressed', async (t) => {
  for (const [at, open, all] of /** @type {const} */ ([[1, 'xy', ['Nets', 'xyq', LAST]],
    [3, '', ['Nets', 'xy', 'q', LAST]]])) {
    const me = await finished(t);
    me.event('pointerdown');
    me.box().setSelectionRange(at, at);
    await yes(me);
    deepEqual(me.boxes(), [open]);
    await me.type('q');
    deepEqual(await me.ends(), [all, []]);
  }
});

test('the page is replaced with somebody else\'s meanwhile: the letters are named', async (t) => {
  const me = await finished(t);
  await me.type('q');
  const theirs = structuredClone(me.editor.section);
  theirs.blocks[1].text = 'Theirs';
  me.editor.section = theirs;
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Nets', 'Theirs'], []]);
  ok(/xy q/.test(me.said()), me.said());
});

// As before.
test('without a letter nothing opens, and no empty paragraph comes', async (t) => {
  for (const [name, blocks, over] of PAGES) {
    const me = await finished(t, blocks);
    await me.all();
    deepEqual([me.texts(), me.boxes()], [[...over, 'Nets', 'xy', LAST], []], name);
  }
});

test('Escape without an empty line: letters go on in the same text', async (t) => {
  const me = await finished(t);
  await me.all();
  await me.open('h1');
  await me.type('!');
  await me.key('Escape');
  await me.type('q');
  await yes(me);
  deepEqual([me.boxes(), await me.ends()], [['Nets!q'], [['Nets!q', 'xy', LAST], []]]);
});
