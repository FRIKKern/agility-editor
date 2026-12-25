// An app takes its time to answer (`accept`). Letters wait for a text that was clicked (clicked-text-letters.test.mjs),
// and one of the late moments comes on top (late-letters-kept.test.mjs): another layout, an emptied paragraph that is
// taken away, a text that is deleted, a composed letter that is given up. Every letter is where the author wrote it, or
// is named.
// The editor looks for the answer every 30 ms (AGAIN in one-click.js). That look is held here until a case lets it go
// (`later`, `all`), so whether a letter comes before it isn't up to the machine.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { later as wait, quiet, slow, view } from '../test-support/slow-app.mjs';

const PICTURE = { id: 'a1', type: 'figure', src: 'https://a.example/a.png', alt: 'A pier' };
const WORDS = [['h1', 'Draft'], ['p1', 'Another paragraph'], ['p2', 'Last line']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

/** @param {any} t @param {any[]} [blocks] */
async function page(t, blocks = WORDS) {
  /** @type {(() => void)[]} */ const looks = [];
  const { setTimeout: start } = globalThis;
  t.mock.method(globalThis, 'setTimeout', (/** @type {[any, number]} */ ...how) =>
    how[1] === 30 ? looks.push(how[0]) : start(...how));
  /** The editor looks, and what comes of it. */
  const later = async (ms = 8) => {
    for (const look of looks.splice(0)) look();
    await wait(ms);
  };
  const { getComputedStyle } = view, me = await slow(t, structuredClone(blocks)), { canvas, editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const hand = mouse(view, quiet);
  const words = (/** @type {string} */ id) => {
    const node = canvas.querySelector(`[data-block-id="${id}"]`);
    return node.querySelector('textarea') ?? node.firstElementChild;
  };
  const write = async (/** @type {string} */ letters) => { for (const letter of letters) await me.press(letter); };
  const click = async (/** @type {string} */ id, /** @type {number} */ n) => {
    await hand.click(words(id), placeOf(canvas, id, n));
    for (let i = 0; i < 2; i++) await wait(1); // The press ends, and then comes the first look.
  };
  return { ...me, words, write, click, later,
    held() { equal(looks.length > 0, true, 'the next look is held'); },
    /** Every answer the app owes. */
    async all(ms = 8) { for (let i = 0; i < 8; i++) { await me.answer(); await later(ms); } },
    /** `!` is written in p1 and on its way, and `xy` waits for h1. */
    async begin() {
      await click('p1', 7);
      await write('!');
      await click('h1', 5);
      await write('xy');
      equal(me.waiting(), 1);
      this.held();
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
      await this.all(40);
      await me.press('Escape');
      await this.all(40);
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
    await me.later(60);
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
    me.held();
    await me.answer();
    // Before the clicked text has opened.
    await me.write('y');
    await me.all(40);
    deepEqual(me.caret(), ['h1', 'Draftxy', 7, 7]);
    if (above.length) match(me.said(), /Not written: “up”\. The text was no longer open\./);
    deepEqual(await me.stored(), above.length ? ['Draftxy', 'Another paragraph', undefined]
      : ['Draftxy', 'Another paragraphup']);
  });
}

for (const both of [false, true]) {
  test(`${both ? 'letters wait for two texts, and the last' : 'the text that letters wait for'
  } is deleted as the yes comes: what is typed on at once is named with them`, async (t) => {
    const me = await page(t), id = both ? 'p2' : 'h1', left = both ? ['Draftxy', 'Another! paragraph']
      : ['Another! paragraph', 'Last line'];
    await me.begin();
    if (both) {
      await me.click('p2', 2);
      await me.write('q');
    }
    me.editor.addEventListener('bp-agility:ops', () => {
      const { accept } = me.editor;
      me.editor.accept = null;
      equal(me.editor.apply({ op: 'remove-block', id }, 'Deleted'), true);
      me.editor.accept = accept;
    }, { once: true });
    await me.answer();
    equal(me.box(), me.canvas, 'no block has the focus');
    // Before the next look at whether the app has answered. Said by themselves they went as the other text opened.
    await me.write('z w');
    await me.all(40);
    includes(me, `Not written: “${both ? 'q' : 'xy'}z w”. The text it was for is gone.`);
    if (both) deepEqual(me.caret(), ['h1', 'Draftxy', 7, 7]);
    deepEqual(await me.stored(), left);
  });
}

/** The app's next answer comes, and somebody else changes the page before anything else hears of it.
 * @param {any} me @param {string} fail @param {any} op */
async function answers(me, fail, op) {
  let done = false;
  for (const type of ['ops', 'error']) {
    me.editor.addEventListener(`bp-agility:${type}`, () => {
      if (done) return;
      done = true;
      const { accept } = me.editor;
      me.editor.accept = null;
      equal(me.editor.apply(op, 'Theirs'), true);
      me.editor.accept = accept;
    });
  }
  me.fail(fail);
  await me.answer();
  equal(done, true);
  me.fail('');
}
const unwritten = (/** @type {string} */ letters) => `“${letters}” was not written: no text is open`;
/** @param {any} me @param {string} words said, and no letters twice in a place */
function includes(me, words) {
  equal(me.said().includes(words), true, me.said());
  for (const { textContent: all } of view.document.querySelectorAll('[role=status], [role=alert]')) {
    equal(all.split(/not written/i).length < 3, true, all);
  }
}

/** Undo is on its way, and `xy` waits for h1, which is deleted as the answer comes. @param {any} me
 * @param {string} fail */
async function undone(me, fail) {
  await me.click('p1', 7);
  await me.write('!');
  await me.press('Escape');
  await me.all();
  await me.click('p1', 3);
  me.undo();
  await quiet();
  equal(me.waiting(), 1, 'the Undo is on its way');
  await me.click('h1', 5);
  await me.write('xy');
  me.held();
  await answers(me, fail, { op: 'remove-block', id: 'h1' });
}

for (const fail of ['', 'no']) {
  test(`Undo is on its way, a text is clicked, and it is deleted as the ${fail || 'yes'
  } comes: the word doesn’t go on in the text before`, async (t) => {
    const me = await page(t);
    await undone(me, fail);
    await me.write('z');
    await me.all(40);
    includes(me, 'Not written: “xyz”. The text it was for is gone.');
    await me.write('w');
    includes(me, unwritten('w'));
    equal(me.box(), me.canvas, 'no text has the caret, and no block the keys');
    deepEqual(await me.stored(), [fail ? 'Another! paragraph' : 'Another paragraph', 'Last line']);
  });

  for (const away of [false, true]) {
    test(`the clicked text is filled from a field as the ${fail || 'yes'} comes, and the author ${away
      ? 'has left the page' : 'types on'}: the reason is the true one`, async (t) => {
      const me = await page(t);
      await me.begin();
      if (away) {
        const out = me.editor.parentElement.appendChild(view.document.createElement('button'));
        out.focus();
      }
      await answers(me, fail, { op: 'set-block-binding', id: 'h1', field: 'intro', mode: 'text' });
      await me.all(40);
      includes(me, 'Not written: “xy”. The text is filled from a field. See Details.');
      if (away) return;
      deepEqual(me.boxes(), fail ? ['Another! paragraph'] : [], 'the text that was refused is open still');
      await me.write('w');
      includes(me, unwritten('w'));
    });
  }
}

// As right for the author: no letter is lost, and none is named twice.
test('Undo is on its way, the clicked text is deleted, and the next letter comes after that was said: each is named',
  async (t) => {
    const me = await page(t);
    await undone(me, '');
    await me.later(60);
    includes(me, 'Not written: “xy”. The text it was for is gone.');
    await me.write('z');
    includes(me, unwritten('z'));
    equal(me.box(), me.canvas, 'no text has the caret, and no block the keys');
    deepEqual(await me.stored(), ['Another paragraph', 'Last line']);
  });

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
    await me.later(60);
    box.value = before;
    box.setSelectionRange(8, 8);
    me.event('input');
    me.event('compositionend');
    await me.later();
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
    await me.later(60);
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
    await me.later(60);
    equal(me.waiting(), 1, 'the letters for h1 are on their way');
    const box = me.words('h1');
    equal(box.value, 'Draftxy');
    me.editor.values = { price: '10' };
    await quiet();
    equal(box.isConnected, false, 'the page is drawn again, and the author is in the other text');
    box.value = ''; // What opens again must not read the box that is gone.
    await me.answer();
    me.fail('');
    await me.later();
    const again = me.words('h1');
    equal(again === box, false);
    equal(again.value, 'Draftxy');
    match(again.title, /not saved/);
    deepEqual(me.caret(), ['p1', 'Another! paragraph', 8, 8]);
    await me.write('w');
    deepEqual(await me.stored(), ['Draftxy', 'Another!w paragraph', 'Last line']);
  });
