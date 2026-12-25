// An app takes its time to answer (`accept`). Letters wait for a text that was clicked (clicked-text-letters.test.mjs),
// and one of the late moments comes on top (late-letters-kept.test.mjs): another layout, an emptied paragraph that is
// taken away, a composed letter that is given up. Every letter is where the author wrote it, or is named.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const PICTURE = { id: 'a1', type: 'figure', src: 'https://a.example/a.png', alt: 'A pier' };
const WORDS = [['h1', 'Draft'], ['p1', 'Another paragraph'], ['p2', 'Last line']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

/** @param {any} t @param {any[]} [blocks] */
async function page(t, blocks = WORDS) {
  const { getComputedStyle } = view, me = await slow(t, structuredClone(blocks)), { canvas, editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const hand = mouse(view, quiet);
  const words = (/** @type {string} */ id) => {
    const node = canvas.querySelector(`[data-block-id="${id}"]`);
    return node.querySelector('textarea') ?? node.firstElementChild;
  };
  const write = async (/** @type {string} */ letters) => { for (const letter of letters) await me.press(letter); };
  const click = (/** @type {string} */ id, /** @type {number} */ n) => hand.click(words(id), placeOf(canvas, id, n));
  return { ...me, words, write, click,
    /** `!` is written in p1 and on its way, and `xy` waits for h1. */
    async begin() {
      await click('p1', 7);
      await write('!');
      await click('h1', 5);
      await write('xy');
      equal(me.waiting(), 1);
    },
    /** Back in p1 by key, as with Shift+Tab from the panel. */
    async back() {
      words('p1').focus();
      me.box().setSelectionRange(8, 8);
      await quiet();
    },
    async layout() {
      editor.frame = 'compact';
      await later();
      equal(canvas.dataset.frame, 'compact');
    },
    /** Every text is finished and answered. */
    async stored() {
      await me.all(40);
      await me.press('Escape');
      await me.all(40);
      deepEqual(me.boxes(), []);
      return me.texts();
    } };
}

for (const well of [true, false]) {
  test(`another layout while letters wait for a clicked text, and ${well ? 'yes' : 'no'}: they go in there`, async (t) => {
    const me = await page(t);
    await me.begin();
    await me.layout();
    await me.write('z');
    if (!well) me.fail('no');
    await me.answer();
    me.fail('');
    await me.write('w');
    await later(60);
    deepEqual(me.caret(), ['h1', 'Draftxyzw', 9, 9]);
    if (!well) equal(me.words('p1').value, 'Another! paragraph', 'refused, and still open');
    equal((await me.stored())[0], 'Draftxyzw');
  });
}

for (const [what, above] of /** @type {[string, any[]][]} */ ([['a picture', [PICTURE]], ['a paragraph', []]])) {
  test(`an emptied paragraph goes below ${what}, and another text is clicked: the letters go in there`, async (t) => {
    const me = await page(t, [...WORDS.slice(0, 2), ...above, WORDS[2]]);
    await me.click('p2', 2);
    me.box().value = '';
    me.event('input');
    await me.key('Backspace');
    await me.write('up');
    await me.click('h1', 5);
    await me.write('x');
    await me.answer();
    // Before the clicked text has opened.
    await me.write('y');
    await me.all(40);
    deepEqual(me.caret(), ['h1', 'Draftxy', 7, 7]);
    if (above.length) match(me.said(), /Not written: “up”\. The text it was for is gone\./);
    deepEqual(await me.stored(), above.length ? ['Draftxy', 'Another paragraph', undefined]
      : ['Draftxy', 'Another paragraphup']);
  });
}

for (const layout of [false, true]) {
  test(`back in the text that waits, a composed letter is given up as the yes comes${layout
    ? ', after another layout' : ''}: writing goes on there`, async (t) => {
    const me = await page(t);
    await me.begin();
    await me.back();
    if (layout) await me.layout();
    const box = me.box(), before = box.value;
    me.event('compositionstart');
    box.setRangeText('´', 8, 8, 'end');
    me.event('input');
    await me.answer();
    await later(60);
    box.value = before;
    box.setSelectionRange(8, 8);
    me.event('input');
    me.event('compositionend');
    await later();
    await me.write('ny');
    await me.all(40);
    deepEqual(me.caret(), ['p1', 'Another!ny paragraph', 10, 10]);
    deepEqual(await me.stored(), ['Draftxy', 'Another!ny paragraph', 'Last line']);
  });
}

// The text isn't asked about now, so the new layout finishes it, and the app is busy with the letters for h1.
test('back in a refused text while the letters that waited are on their way, and another layout: the caret stays',
  async (t) => {
    const me = await page(t);
    await me.begin();
    me.fail('no');
    await me.answer();
    me.fail('');
    await me.back();
    await later(60);
    equal(me.waiting(), 1, 'the letters for h1 are on their way');
    await me.write('?');
    await me.layout();
    await me.write('w');
    deepEqual(me.caret(), ['p1', 'Another!?w paragraph', 10, 10]);
    deepEqual(await me.stored(), ['Draftxy', 'Another!?w paragraph', 'Last line']);
  });

// With two texts open, only the one the author is in stays as the page is drawn again. The other opens anew on a no.
test('letters are on their way, their text is drawn away, and the app says no: it opens again with them',
  async (t) => {
    const me = await page(t);
    await me.begin();
    me.fail('no');
    await me.answer();
    await me.back();
    await later(60);
    equal(me.waiting(), 1, 'the letters for h1 are on their way');
    const box = me.words('h1');
    equal(box.value, 'Draftxy');
    me.editor.values = { price: '10' };
    await quiet();
    equal(box.isConnected, false, 'the page is drawn again, and the author is in the other text');
    box.value = ''; // What opens again must not read the box that is gone.
    await me.answer();
    me.fail('');
    await later();
    const again = me.words('h1');
    equal(again === box, false);
    equal(again.value, 'Draftxy');
    match(again.title, /not saved/);
    deepEqual(me.caret(), ['p1', 'Another! paragraph', 8, 8]);
    await me.write('w');
    deepEqual(await me.stored(), ['Draftxy', 'Another!w paragraph', 'Last line']);
  });
