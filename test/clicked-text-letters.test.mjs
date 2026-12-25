// An app takes its time to answer (`accept`), letters wait for one text, and the author presses in another. The next
// letter goes into the text that was clicked last. When the answer draws the page under the button, what was pressed is
// gone, and a browser sends no click then: here only `pointerup` is sent, as Chrome does.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const BLOCKS = [['h1', 'Draft'], ['p1', 'Another paragraph'], ['p2', 'Last line'], ['p3', 'The end']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

/** `!` is written in p1 and on its way, and `xy` waits for h1. @param {any} t */
async function start(t) {
  const { getComputedStyle } = view, me = await slow(t, structuredClone(BLOCKS)), { canvas, editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const hand = mouse(view, quiet), node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const words = (/** @type {string} */ id) => node(id).querySelector('textarea') ?? node(id).firstElementChild;
  const at = (/** @type {string} */ id, /** @type {number} */ n) => placeOf(canvas, id, n);
  const write = async (/** @type {string} */ letters) => { for (const letter of letters) await me.press(letter); };
  const click = (/** @type {string} */ id, /** @type {number} */ n) => hand.click(words(id), at(id, n));
  await click('p1', 7);
  await write('!');
  await click('h1', 5);
  await write('xy');
  equal(me.waiting(), 1);
  return { ...me, hand, node, words, at, write, click,
    /** The button goes down, and the app says yes before it is up. */
    async pressedAsItAnswers(/** @type {string} */ id, /** @type {number} */ n) {
      const under = words(id);
      await hand.down(under, at(id, n), { buttons: 1 });
      await me.answer();
      await later(80);
      equal(under.isConnected, false, 'what was pressed is gone');
      equal(node('h1').querySelector('textarea'), null, 'nothing opens under the button');
    },
    /** @param {any} place @param {boolean} [click] whether the browser sends a click too */
    up(place, click = false) {
      hand.send(canvas, 'pointerup', place);
      if (click) hand.send(canvas, 'click', place);
    },
    /** Where the caret is. */
    caret: () => [me.box().closest('[data-block-id]')?.dataset.blockId, me.box().value, me.box().selectionStart],
    /** Every text is finished and answered. @returns {Promise<string[]>} the words on the page */
    async stored() {
      await me.all(40);
      if (me.box().localName === 'textarea') await me.press('Escape');
      await me.all(40);
      deepEqual(me.boxes(), []);
      return editor.section.blocks.map((/** @type {any} */ block) => block.text);
    } };
}

for (const [name, sends] of /** @type {[string, boolean][]} */ ([['no click comes', false], ['a click comes', true]])) {
  test(`the app answers while the button is down, and ${name}: the next letter goes where it was`, async (t) => {
    const me = await start(t), at = me.at('p2', 2);
    await me.pressedAsItAnswers('p2', 2);
    me.up(at, sends);
    // At once, with nothing in between.
    await me.press('z');
    await me.all(40);
    deepEqual([me.caret(), me.boxes()], [['p2', 'Lazst line', 3], ['Lazst line']], 'it opens once');
    await me.press('w');
    deepEqual(await me.stored(), ['Draftxy', 'Another! paragraph', 'Lazwst line', 'The end']);
  });
}

test('the app answers while the button is down in the text it was asked about: writing goes on there', async (t) => {
  const me = await start(t), at = me.at('p1', 3);
  await me.pressedAsItAnswers('p1', 3);
  me.up(at);
  await quiet();
  await me.press('z');
  await me.all(40);
  deepEqual(me.caret(), ['p1', 'Anozther! paragraph', 4]);
  deepEqual(await me.stored(), ['Draftxy', 'Anozther! paragraph', 'Last line', 'The end']);
});

for (const [name, sends] of /** @type {[string, boolean][]} */ ([['no click comes', false], ['a click comes', true]])) {
  test(`letters wait for two texts, and a third is pressed as the app answers, and ${name}: none is lost`,
    async (t) => {
      const me = await start(t), at = me.at('p3', 0);
      await me.click('p2', 2);
      await me.write('d');
      await me.pressedAsItAnswers('p3', 0);
      me.up(at, sends);
      await me.press('z');
      await me.press('w');
      await me.all(40);
      deepEqual(me.caret(), ['p3', 'zwThe end', 2]);
      deepEqual(await me.stored(), ['Draftxy', 'Another! paragraph', 'Ladst line', 'zwThe end']);
    });
}

test('letters wait for two texts, and the author is in neither: the caret ends in the last one', async (t) => {
  const me = await start(t);
  await me.click('p2', 2);
  await me.write('q');
  await me.all(40);
  deepEqual([me.caret(), me.boxes()], [['p2', 'Laqst line', 3], ['Laqst line']]);
  deepEqual(await me.stored(), ['Draftxy', 'Another! paragraph', 'Laqst line', 'The end']);
});

test('the button is let go outside the page, or after a drag: only the letters that wait go in', async (t) => {
  for (const drag of [false, true]) await t.test(drag ? 'a drag' : 'outside', async (t) => {
    const me = await start(t), at = me.at('p2', 2);
    await me.pressedAsItAnswers('p2', 2);
    if (drag) me.up({ ...at, x: at.x + 10 });
    else me.hand.send(view.document, 'pointerup', at);
    await me.all(40);
    deepEqual([me.caret(), me.boxes()], [['h1', 'Draftxy', 7], ['Draftxy']]);
  });
});

test('a finger on another text while letters wait: they are stored, and that text doesn’t open', async (t) => {
  const me = await start(t);
  await mouse(view, quiet, 'touch').click(me.words('p2'), me.at('p2', 2));
  await me.all(40);
  equal(me.node('p2').querySelector('textarea'), null);
  deepEqual(await me.stored(), ['Draftxy', 'Another! paragraph', 'Last line', 'The end']);
});

/** The app says no to p1, and the author presses there before the next look at whether the app has answered.
 * @param {any} t @param {(me: any) => Promise<void>} [before] */
async function backInRefused(t, before) {
  const was = globalThis.setTimeout;
  /** @type {(() => void)[]} */ const looks = [];
  const again = () => { globalThis.setTimeout = was; };
  t.after(again);
  // How often one-click.js looks. The rest goes on as ever.
  globalThis.setTimeout = /** @type {any} */ ((/** @type {any} */ run, /** @type {number} */ ms, /** @type {any[]} */
    ...more) => ms === 30 ? looks.push(run) : was(run, ms, ...more));
  const me = await start(t);
  await before?.(me);
  me.fail('no');
  await me.answer();
  await later();
  equal(me.words('p1').value, 'Another! paragraph', 'refused, and still open');
  equal(me.node('h1').querySelector('textarea'), null, 'the click in the other text still waits');
  await me.click('p1', 8);
  deepEqual(me.caret(), ['p1', 'Another! paragraph', 8]);
  again();
  for (const look of looks) look();
  await later();
  return me;
}

test('back in a text the app said no to, while letters wait for another: writing goes on there', async (t) => {
  const me = await backInRefused(t);
  me.fail('');
  equal(me.waiting(), 1, 'the letters that waited are on their way');
  await me.press('?');
  await me.all(40);
  deepEqual([me.caret(), me.boxes()], [['p1', 'Another!? paragraph', 9], ['Another!? paragraph']]);
  equal(me.texts()[0], 'Draftxy');
  deepEqual(await me.stored(), ['Draftxy', 'Another!? paragraph', 'Last line', 'The end']);
  // The author's text is one step, and the letters that waited are one.
  for (const want of [['Draftxy', 'Another paragraph'], ['Draft', 'Another paragraph']]) {
    me.undo();
    await me.all(40);
    deepEqual(me.texts().slice(0, 2), want);
  }
});

test('the same while letters wait for two others: both are stored, and the caret stays', async (t) => {
  const me = await backInRefused(t, async (me) => {
    await me.click('p2', 2);
    await me.write('q');
  });
  me.fail('');
  await me.press('?');
  await me.all(40);
  deepEqual([me.caret(), me.boxes()], [['p1', 'Another!? paragraph', 9], ['Another!? paragraph']]);
  deepEqual(await me.stored(), ['Draftxy', 'Another!? paragraph', 'Laqst line', 'The end']);
});

test('and the app says no to the letters that waited: they stay with the reason, and so does the caret', async (t) => {
  const me = await backInRefused(t);
  await me.press('?');
  await me.answer();
  await later();
  deepEqual(me.caret(), ['p1', 'Another!? paragraph', 9]);
  const box = me.words('h1');
  equal(box.value, 'Draftxy');
  match(box.title, /not saved/);
  match(me.said(), /not saved/);
});
