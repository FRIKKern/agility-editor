// An app takes its time to answer (`accept`), letters wait for one text, and the author presses in another. The next
// letter goes into the text that was clicked last. When the answer draws the page under the button, what was pressed is
// gone, and a browser sends no click then: here only `pointerup` is sent, as Chrome does.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const BLOCKS = [['h1', 'Draft'], ['p1', 'Another paragraph'], ['p2', 'Last line'], ['p3', 'The end']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

/** `!` is written in p1 and on its way, and `xy` waits for h1. @param {any} t
 * @param {(me: any) => Promise<void>} [first] what is written in p1 instead */
async function start(t, first) {
  const { getComputedStyle } = view, me = await slow(t, structuredClone(BLOCKS)), { canvas, editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const hand = mouse(view, quiet), node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const words = (/** @type {string} */ id) => node(id).querySelector('textarea') ?? node(id).firstElementChild;
  const at = (/** @type {string} */ id, /** @type {number} */ n) => placeOf(canvas, id, n);
  const write = async (/** @type {string} */ letters) => { for (const letter of letters) await me.press(letter); };
  const click = (/** @type {string} */ id, /** @type {number} */ n) => hand.click(words(id), at(id, n));
  if (first) await first({ ...me, click, write });
  else {
    await click('p1', 7);
    await write('!');
  }
  await click('h1', 5);
  await write('xy');
  equal(me.waiting(), 1);
  return { ...me, hand, node, words, at, write, click,
    /** The button goes down, and the app says yes before it is up. */
    async pressedAsItAnswers(/** @type {string} */ id, /** @type {number} */ n) {
      await later(); // No hand is faster: the click before is over (../src/canvas/press-on.js).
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

// This and the finger further down were right before the mend too: they guard what it could have broken.
test('letters wait for two texts, and the author is in neither: the caret ends in the last one', async (t) => {
  const me = await start(t);
  await me.click('p2', 2);
  await me.write('q');
  await me.all(40);
  deepEqual([me.caret(), me.boxes()], [['p2', 'Laqst line', 3], ['Laqst line']]);
  deepEqual(await me.stored(), ['Draftxy', 'Another! paragraph', 'Laqst line', 'The end']);
});

/** Enter at the end of p1: the empty line below it goes when the author leaves it. @param {any} me */
async function newLine(me) {
  await me.click('p1', 17);
  await me.press('!');
  await me.press('Enter');
  deepEqual(me.boxes(), ['Another paragraph!\n']);
}
/** p1 is emptied, and the app is asked to take it away. @param {any} me */
async function emptied(me) {
  await me.click('p1', 7);
  me.box().value = '';
  me.event('input');
  await me.press('Enter');
}
/** `q` is written in p1, in the line that goes when the app has said yes. @param {any} me @param {number} line */
async function inWhatGoes(me, line) {
  await me.hand.click(me.words('p1'), placeOf(me.canvas, 'p1', 0, line));
  await me.write('q');
}

for (const [name, first, line, left] of /** @type {[string, (me: any) => Promise<void>, number, string[]][]} */ ([
  ['a new line that is gone', newLine, 1, ['Another paragraph!']], ['an emptied text that is gone', emptied, 0, []],
])) {
  for (const early of ['z', '']) {
    test(`letters wait for ${name} too, and the author clicks another text and types ${early || 'nothing'
    }: the caret ends there`, async (t) => {
      const me = await start(t, first);
      await inWhatGoes(me, line);
      await me.click('p2', 2);
      await me.write(early);
      equal(me.waiting(), 1, 'the app has not answered');
      await me.all(40);
      deepEqual([me.caret(), me.boxes()], [['p2', `La${early}st line`, 2 + early.length], [`La${early}st line`]]);
      match(me.said(), /Not written: “q”/);
      await me.press('w');
      deepEqual(await me.stored(), ['Draftxy', ...left, `La${early}wst line`, 'The end']);
    });
  }
}

// Right before the mend too: the author is in the first text because they went there.
test('the same, and the author clicks in the first text again once it has opened: the caret stays there', async (t) => {
  const me = await start(t, newLine);
  await inWhatGoes(me, 1);
  await me.click('p2', 2);
  await me.write('z');
  await me.answer();
  await later(80);
  equal(me.words('h1').value, 'Draftxy', 'it has opened, and its letters are in it');
  await me.click('h1', 7);
  await me.all(40);
  deepEqual([me.caret(), me.boxes()], [['h1', 'Draftxy', 7], ['Draftxy']]);
  await me.press('?');
  deepEqual(await me.stored(), ['Draftxy?', 'Another paragraph!', 'Lazst line', 'The end']);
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

/** How often one-click.js looks whether the app has answered. Held here, until the test lets it look: a letter comes
 * before that. The rest goes on as ever. @param {any} t @returns {() => void} lets it look */
function looksHeld(t) {
  const was = globalThis.setTimeout;
  /** @type {(() => void)[]} */ const looks = [];
  const again = () => { globalThis.setTimeout = was; };
  t.after(again);
  globalThis.setTimeout = /** @type {any} */ ((/** @type {any} */ run, /** @type {number} */ ms, /** @type {any[]} */
    ...more) => ms === 30 ? looks.push(run) : was(run, ms, ...more));
  return () => {
    again();
    for (const look of looks.splice(0)) look();
  };
}

/** The app says no to p1, and the author goes there before the next look at whether the app has answered: with the
 * mouse, or by key, as with Shift+Tab from the panel. @param {any} t @param {(me: any) => Promise<void>} [before]
 * @param {boolean} [byKey] */
async function backInRefused(t, before, byKey = false) {
  const look = looksHeld(t);
  const me = await start(t);
  await before?.(me);
  me.fail('no');
  await me.answer();
  await later();
  equal(me.words('p1').value, 'Another! paragraph', 'refused, and still open');
  equal(me.node('h1').querySelector('textarea'), null, 'the click in the other text still waits');
  if (byKey) {
    me.words('p1').focus();
    me.box().setSelectionRange(8, 8);
    await quiet();
  } else await me.click('p1', 8);
  deepEqual(me.caret(), ['p1', 'Another! paragraph', 8]);
  look();
  for (let i = 0; i < 100 && !me.waiting(); i++) await later();
  equal(me.waiting(), 1, 'the letters that waited are on their way');
  return me;
}

test('back in a text the app said no to, while letters wait for another: writing goes on there', async (t) => {
  const me = await backInRefused(t);
  me.fail('');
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

test('the same when the author goes back there by key', async (t) => {
  const me = await backInRefused(t, undefined, true);
  me.fail('');
  await me.press('?');
  await me.all(40);
  deepEqual([me.caret(), me.boxes()], [['p1', 'Another!? paragraph', 9], ['Another!? paragraph']]);
  deepEqual(await me.stored(), ['Draftxy', 'Another!? paragraph', 'Last line', 'The end']);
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

// The answer puts the caret back in the text Undo was pressed in. That is the page's doing, not the author's.
for (const side of /** @type {const} */ (['undo', 'redo'])) {
  for (const early of ['', 'z']) {
    test(`${side} is on its way, another text is clicked, and ${early ? 'a letter' : 'nothing'
    } is typed before the answer: writing goes on where the click was`, async (t) => {
      const { getComputedStyle } = view, me = await slow(t, structuredClone(BLOCKS)), { canvas } = me;
      t.after(() => { view.getComputedStyle = getComputedStyle; });
      draw(view, canvas);
      const hand = mouse(view, quiet);
      const click = async (/** @type {string} */ id, /** @type {number} */ n) => {
        const node = canvas.querySelector(`[data-block-id="${id}"]`);
        await hand.click(node.querySelector('textarea') ?? node.firstElementChild, placeOf(canvas, id, n));
      };
      await click('p1', 7);
      await me.press('!');
      await me.press('Escape');
      await me.all(40);
      if (side === 'redo') {
        me.undo();
        await me.all(40);
      }
      const [was, now] = side === 'undo' ? ['Another! paragraph', 'Another paragraph']
        : ['Another paragraph', 'Another! paragraph'];
      await click('p1', 3);
      deepEqual([me.boxes(), me.waiting()], [[was], 0], 'open, with nothing changed in it');
      me[side]();
      await quiet();
      equal(me.waiting(), 1, `the ${side} is on its way`);
      await click('p2', 2);
      if (early) await me.press(early);
      await me.all(40);
      equal(me.texts()[1], now);
      const at = me.box();
      deepEqual([at.closest('[data-block-id]')?.dataset.blockId, at.value, at.selectionStart, me.boxes()],
        ['p2', `La${early}st line`, 2 + early.length, [`La${early}st line`]]);
      await me.press('w');
      await me.press('Escape');
      await me.all(40);
      deepEqual([me.texts(), me.boxes()], [['Draft', now, `La${early}wst line`, 'The end'], []]);
    });
  }
}

/** The author has written in p1, and is in it again with nothing changed when they press Undo or Redo. The app hasn't
 * answered. @param {any} t @param {'undo' | 'redo'} side @param {boolean} [twice] two steps, and two presses */
async function onItsWay(t, side, twice = false) {
  const { getComputedStyle } = view, me = await slow(t, structuredClone(BLOCKS)), { canvas } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const hand = mouse(view, quiet), node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const words = (/** @type {string} */ id) => node(id).querySelector('textarea') ?? node(id).firstElementChild;
  const click = (/** @type {string} */ id, /** @type {number} */ n) => hand.click(words(id), placeOf(canvas, id, n));
  const pages = ['Another paragraph'];
  for (const letter of twice ? ['!', '?'] : ['!']) {
    await click('p1', 6 + pages.length);
    await me.press(letter);
    await me.press('Escape');
    await me.all(40);
    pages.push(me.texts()[1]);
  }
  deepEqual(pages, ['Another paragraph', 'Another! paragraph', 'Another!? paragraph'].slice(0, pages.length));
  if (side === 'redo') for (let i = 1; i < pages.length; i++) {
    me.undo();
    await me.all(40);
  }
  if (me.box().localName !== 'textarea') await click('p1', 3);
  equal(me.boxes()[0], side === 'undo' ? pages.at(-1) : pages[0], 'open, with nothing changed in it');
  for (let i = 1; i < pages.length; i++) {
    me[side]();
    await quiet();
  }
  equal(me.waiting(), 1, `the ${side} is on its way`);
  return { ...me, hand, node, words, click, was: me.texts()[1], now: side === 'undo' ? pages[0] : pages.at(-1),
    /** Where the caret is. */
    caret: () => [me.box().closest('[data-block-id]')?.dataset.blockId, me.box().value, me.box().selectionStart],
    async stored() {
      await me.press('Escape');
      await me.all(40);
      deepEqual(me.boxes(), []);
      return me.texts();
    } };
}

for (const side of /** @type {const} */ (['undo', 'redo'])) {
  for (const twice of [false, true]) {
    test(`${twice ? 'two' : 'one'} ${side} on the way, another text is clicked, and a letter comes right after each ${
      ''}answer: the whole word goes where the click was`, async (t) => {
      const me = await onItsWay(t, side, twice), look = looksHeld(t);
      await me.click('p2', 2);
      const early = twice ? 'zx' : 'z';
      for (const letter of early) {
        equal(me.waiting(), 1);
        await me.answer();
        await me.press(letter);
      }
      equal(me.waiting(), 0);
      look();
      await me.all(40);
      deepEqual([me.caret(), me.boxes()], [['p2', `La${early}st line`, 2 + early.length], [`La${early}st line`]]);
      await me.press('w');
      deepEqual(await me.stored(), ['Draft', me.now, `La${early}wst line`, 'The end']);
    });
  }

  test(`the app says no to the ${side}, and a letter comes right after: it goes where the click was`, async (t) => {
    const me = await onItsWay(t, side), look = looksHeld(t);
    await me.click('p2', 2);
    me.fail('no');
    await me.answer();
    me.fail('');
    await me.press('z');
    look();
    await me.all(40);
    deepEqual([me.caret(), me.boxes()], [['p2', 'Lazst line', 3], ['Lazst line']]);
    deepEqual(await me.stored(), ['Draft', me.was, 'Lazst line', 'The end']);
  });
}

test('letters were written in the text before too, while the Undo was on its way: each word is in its own text',
  async (t) => {
    const me = await onItsWay(t, 'undo'), look = looksHeld(t);
    await me.press('q');
    await me.click('p2', 2);
    await me.answer();
    await me.press('z');
    look();
    await me.all(40);
    deepEqual(me.caret(), ['p2', 'Lazst line', 3]);
    const [, first, second] = await me.stored();
    deepEqual([first.length, first.replace('q', ''), second], [me.now.length + 1, me.now, 'Lazst line']);
  });

// Right before the mend too.
test('the Undo is answered, and the author is in a field outside: the caret stays there', async (t) => {
  const me = await onItsWay(t, 'undo'), field = view.document.createElement('input');
  view.document.body.append(field);
  await me.click('p2', 2);
  await me.press('z');
  field.focus();
  await me.answer();
  equal(me.box(), field);
  await me.all(40);
  equal(me.box(), field);
  deepEqual(me.texts(), ['Draft', me.now, 'Lazst line', 'The end']);
});

/** The button goes down in p2, the app answers, and the button comes up. @param {any} me @param {boolean} sends whether
 * the browser sends a click too */
async function pressedMeanwhile(me, sends) {
  await later(); // No hand is faster: the click before is over (../src/canvas/press-on.js).
  const under = me.words('p2'), at = placeOf(me.canvas, 'p2', 2);
  await me.hand.down(under, at, { buttons: 1 });
  await me.answer();
  await later(80);
  equal(under.isConnected, false, 'what was pressed is gone');
  equal(me.node('p2').querySelector('textarea'), null, 'nothing opens under the button');
  me.hand.send(me.canvas, 'pointerup', at);
  if (sends) me.hand.send(me.canvas, 'click', at);
}
for (const side of /** @type {const} */ (['undo', 'redo'])) {
  for (const [well, sends] of [[true, false], [true, true], [false, false]]) {
    test(`the app says ${well ? 'yes' : 'no'} to the ${side} while the button is down on another text, and ${
      sends ? 'a' : 'no'} click comes: that text opens where it was pressed`, async (t) => {
      const me = await onItsWay(t, side);
      if (!well) me.fail('no');
      await pressedMeanwhile(me, sends);
      me.fail('');
      // At once, with nothing in between.
      await me.press('z');
      await me.all(40);
      deepEqual([me.caret(), me.boxes()], [['p2', 'Lazst line', 3], ['Lazst line']], 'it opens once');
      await me.press('w');
      deepEqual(await me.stored(), ['Draft', well ? me.now : me.was, 'Lazwst line', 'The end']);
    });
  }
}

test('the button is let go outside the page before the answer: the Undo puts the caret back as ever', async (t) => {
  const me = await onItsWay(t, 'undo'), at = placeOf(me.canvas, 'p2', 2);
  await later();
  await me.hand.down(me.words('p2'), at, { buttons: 1 });
  me.hand.send(view.document, 'pointerup', at);
  await later();
  await me.answer();
  await me.all(40);
  equal(me.caret()[0], 'p1');
  equal(me.node('p2').querySelector('textarea'), null);
});

test('a letter is composed as the Undo is answered, and the press on another text ends it: that text opens',
  async (t) => {
    const me = await onItsWay(t, 'undo'), box = me.box(), at = placeOf(me.canvas, 'p2', 2);
    const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
    event('compositionstart');
    box.setRangeText('é', 3, 3, 'end');
    event('input');
    await me.answer();
    await later();
    equal(me.box(), box, 'the letter isn’t cut short');
    // A browser ends it as the focus goes, before the text loses it.
    me.canvas.addEventListener('pointerdown', () => event('compositionend'), { once: true, capture: true });
    await me.hand.down(me.words('p2'), at, { buttons: 1 });
    await later();
    me.hand.send(me.canvas, 'pointerup', at);
    await me.press('z');
    await me.all(40);
    deepEqual([me.caret(), me.boxes()], [['p2', 'Lazst line', 3], ['Lazst line']]);
    const [, first, second] = await me.stored();
    deepEqual([first.length, first.replace('é', ''), second], [me.now.length + 1, me.now, 'Lazst line']);
  });

/** A page without a title and a first text, and the button down on one of them as the app answers. `before`: what it
 * answers: a step, the same while letters wait for p3, or an Undo.
 * @param {any} t @param {'h1' | 'p1'} id @param {'step' | 'letters' | 'undo'} before @param {string} [pointer] */
async function onSample(t, id, before, pointer = 'mouse') {
  const { getComputedStyle } = view, me = await slow(t, [{ id: 'h1', type: 'heading', level: 1, heading: '' },
    { id: 'p1', type: 'paragraph', text: '' }, ...structuredClone(BLOCKS.slice(2))]), { canvas } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const hand = mouse(view, quiet), node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const words = (/** @type {string} */ id) => node(id).querySelector('textarea') ?? node(id).firstElementChild;
  const click = (/** @type {string} */ id, /** @type {number} */ n) => hand.click(words(id), placeOf(canvas, id, n));
  await click('p2', 4);
  await me.press('!');
  if (before === 'letters') {
    await click('p3', 3);
    await me.press('x');
    await me.press('y');
  } else await me.press('Escape');
  if (before === 'undo') {
    await me.all(40);
    await click('p2', 2);
    me.undo();
    await quiet();
  }
  equal(me.waiting(), 1);
  await later();
  const under = words(id), at = placeOf(canvas, id, 0), finger = mouse(view, quiet, pointer);
  equal(node(id).dataset.sample, id === 'h1' ? 'title' : 'text');
  await finger.down(under, at, { buttons: 1 });
  await me.answer();
  await later(80);
  equal(under.isConnected, false, 'what was pressed is gone');
  equal(node(id).querySelector('textarea'), null, 'nothing opens under the button');
  return { ...me, node, at, hand: finger,
    rest: [before === 'undo' ? 'Last line' : 'Last! line', before === 'letters' ? 'Thexy end' : 'The end'] };
}
for (const id of /** @type {const} */ (['h1', 'p1'])) for (const before of /** @type {const} */ (['step', 'letters',
  'undo'])) for (const sends of [false, true]) {
  test(`the app answers ${before === 'undo' ? 'an Undo' : before === 'letters' ? 'while letters wait for a text'
    : 'a step'} while the button is down on ${id === 'h1' ? '“Title”' : '“Start writing”'}, and ${sends ? 'a' : 'no'
  } click comes: it opens, once`, async (t) => {
    const me = await onSample(t, id, before);
    me.hand.send(me.canvas, 'pointerup', me.at);
    const box = me.node(id).querySelector('textarea');
    equal(me.box(), box, 'at once');
    if (sends) me.hand.send(me.canvas, 'click', me.at);
    await me.type('z');
    await me.all(40);
    equal(me.box().value, 'z');
    deepEqual(me.boxes(), ['z']);
    await me.type('w');
    await me.key('Escape');
    await me.all(40);
    deepEqual([me.texts(), me.boxes()], [[...(id === 'h1' ? ['zw', ''] : ['', 'zw']), ...me.rest], []]);
  });
}

test('and a screen reader’s own press right after it opens the other one too', async (t) => {
  const me = await onSample(t, 'h1', 'step');
  me.hand.send(me.canvas, 'pointerup', me.at);
  equal(me.box(), me.node('h1').querySelector('textarea'));
  me.node('p1').dispatchEvent(new view.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
  await me.all(40);
  equal(me.box().closest('[data-block-id]')?.dataset.blockId, 'p1');
  equal(me.box().localName, 'textarea');
});

test('a drag, a press the browser takes over, and a finger open no “Title” as they come up', async (t) => {
  for (const how of ['drag', 'cancelled', 'finger']) await t.test(how, async (t) => {
    const me = await onSample(t, 'h1', 'step', how === 'finger' ? 'touch' : 'mouse');
    if (how === 'drag') me.hand.send(me.canvas, 'pointermove', { ...me.at, x: me.at.x + 10 }, { buttons: 1 });
    if (how === 'cancelled') me.hand.send(me.canvas, 'pointercancel', me.at);
    me.hand.send(me.canvas, 'pointerup', me.at);
    await me.all(40);
    equal(me.node('h1').querySelector('textarea'), null);
  });
});
