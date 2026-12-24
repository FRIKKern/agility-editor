// A click in a text that is open while the app decides: the letters after it go into the paragraph that was clicked, at
// the place in its words, whatever the page looks like when the answer comes. Nothing is found by where it was drawn.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { open } from '../test-support/clicks-out.mjs';
import { later, view } from '../test-support/slow-app.mjs';

/** As the answer comes, everything stands somewhere else. @param {any} t @param {any} me */
function moved(t, me) {
  const { document } = view, was = document.elementFromPoint;
  document.elementFromPoint = () => me.canvas.querySelector('[data-block-id=h1]').firstElementChild;
  t.after(() => { document.elementFromPoint = was; });
}
/** @param {any} t @param {boolean} left the author goes outside @param {(me: any) => Promise<unknown>} write */
async function after(t, left, write) {
  const me = await open(t);
  await write(me);
  moved(t, me);
  if (left) { await me.out(); await me.end(); } else {
    await me.all(35);
    await me.all(35);
    await me.key('Escape');
    await me.all(35);
  }
  deepEqual(me.boxes(), []);
  return me;
}

for (const left of [true, false]) {
  const who = left ? 'gone outside' : 'still in the page';
  test(`${who}: a new paragraph is clicked again before it has a block`, async (t) => {
    const me = await after(t, left, async (me) => {
      await me.open('p1');
      await me.press('Enter');
      for (const letter of 'New') await me.press(letter);
      await me.click('h1', 'B');
      await me.click('p1', 'X', 1);
      await me.click('h1', 'C', 1);
      await me.click('p1', 'Y', 2);
    });
    // B isn't on the page yet at the second click there, which is between the D and the r.
    deepEqual(me.texts(), ['BDCraft', 'Another paragraph', 'NXeYw']);
  });

  test(`${who}: the line after Enter, and the words above it, each their own`, async (t) => {
    const me = await after(t, left, async (me) => {
      await me.open('p1');
      await me.press('!');
      await me.press('Enter');
      for (const letter of 'New') await me.press(letter);
      await me.click('h1', 'B');
      await me.click('p1', 'X', 1, 1);
      await me.click('p1', 'Y', 7, 0);
    });
    deepEqual(me.texts(), ['BDraft', 'AnotherY paragraph!', 'NXew']);
  });

  test(`${who}: a paragraph that was split, clicked in both halves`, async (t) => {
    const me = await after(t, left, async (me) => {
      await me.open('p1');
      me.box().setSelectionRange(7, 7);
      await me.press('Enter');
      await me.click('h1', 'B');
      await me.click('p1', 'X', 3, 1);
      await me.click('p1', 'Y', 2, 0);
    });
    deepEqual(me.texts(), ['BDraft', 'AnYother', 'paXragraph']);
  });

  test(`${who}: a text that is on its way keeps the place of the click`, async (t) => {
    const me = await after(t, left, async (me) => {
      await me.click('p1', 'A');
      await me.click('h1', 'B');
      await me.click('p1', 'X', 9);
      await me.click('p1', 'Y', 9);
    });
    deepEqual(me.texts(), ['BDraft', 'AAnother XYparagraph']);
  });
}

test('the app says no to a new paragraph: both clicks in it are kept there', async (t) => {
  const me = await open(t);
  await me.open('p1');
  await me.press('Enter');
  for (const letter of 'New') await me.press(letter);
  await me.click('h1', 'B');
  await me.click('p1', 'X', 1);
  await me.click('p1', 'Y', 2);
  moved(t, me);
  await me.out();
  await me.answered(false);
  await me.end();
  deepEqual([me.texts(), me.boxes()], [['BDraft', 'Another paragraph', 'NXeYw'], []]);
});

test('an empty line after Enter is clicked: its letters go in no other text, and that is said', async (t) => {
  const me = await open(t);
  await me.open('p1');
  await me.press('!');
  await me.press('Enter');
  await me.click('h1', 'B');
  await me.click('p1', 'X', 0, 1);
  await me.out();
  await me.end();
  deepEqual([me.texts(), me.boxes()], [['BDraft', 'Another paragraph!'], []]);
  equal(me.note(), 'Not written: “X”. The text it was for is gone.');
});

test('somebody else changes a text that is on its way: the letters go last in it, and that is said', async (t) => {
  const me = await open(t);
  // It comes with the answer: until then the page takes no other step.
  me.editor.addEventListener('bp-agility:ops', () => me.change('p1', 'Theirs'), { once: true });
  await me.click('p1', 'A');
  await me.click('h1', 'B');
  await me.click('p1', 'X', 3);
  await me.out();
  await me.end();
  deepEqual([me.texts(), me.boxes()], [['BDraft', 'TheirsX'], []]);
  match(me.note(), /^Written last in its text: “X”\./);
});

// The app's yes gives the paragraph a block of its own, under another id. The author is in it all the same.
for (const pause of [0, 35]) for (const [name, keys, click, texts, end] of /** @type {const} */ ([
  ['a new paragraph', 'New', [3, 0], ['BDraft', 'Another paragraph', 'New'], ['NewXYZ', 6]],
  ['the second half of a split', '', [3, 1], ['BDraft', 'Another', 'paragraph'], ['paXYZragraph', 5]],
])) test(`${name} is clicked again, and writing goes on ${pause} ms after the first yes`, async (t) => {
  const me = await open(t);
  await me.open('p1');
  if (!keys) me.box().setSelectionRange(7, 7);
  await me.press('Enter');
  for (const letter of keys) await me.press(letter);
  await me.click('h1', 'B');
  await me.click('p1', 'X', ...click);
  await me.answer();
  await later(pause);
  await me.press('Y');
  await me.all(35);
  await me.press('Z');
  const box = me.box(), made = me.editor.section.blocks[2].id;
  deepEqual([me.texts(), me.boxes()], [texts, [end[0]]]);
  deepEqual([box.closest('[data-block-id]')?.dataset.blockId, box.value, box.selectionStart], [made, ...end]);
  await me.press('Escape');
  await me.all(35);
  deepEqual([me.texts(), me.boxes()], [[...texts.slice(0, 2), end[0]], []]);
});
