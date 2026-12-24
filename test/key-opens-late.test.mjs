// Another text opened with Enter, F2 or a double click before an app has answered a step (`accept`). It can't open yet,
// so what is typed is kept, and goes into it when it opens, as after one click with the mouse (one-click-letters.test).
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const BLOCKS = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  { id: 'p1', type: 'paragraph', text: 'First' }, { id: 'p2', type: 'paragraph', text: 'Last' }];

/** @param {any} t @param {any[]} [blocks] */
async function open(t, blocks = BLOCKS) {
  const me = await slow(t, structuredClone(blocks)), { canvas, editor } = me;
  const node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const type = async (/** @type {string} */ letters) => { for (const letter of letters) await me.press(letter); };
  return { ...me, node, write: type,
    bar: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((/** @type {HTMLElement} */ at) => !at.closest('[hidden]')).map((at) => at.textContent.trim()).join(' '),
    /** Chooses the block, and opens its text. */
    async go(/** @type {string} */ id, /** @type {string} */ way) {
      editor.focusBlock(id);
      await quiet();
      if (way !== 'a double click') { await me.press(way); return; }
      const at = node(id).querySelector('textarea') ?? node(id).firstElementChild;
      at.dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      await quiet();
    },
    /** A step is on its way: `First!`. */
    async sends() {
      await me.open('p1');
      await type('!');
      await me.press('Escape');
      equal(me.waiting(), 1);
    },
    /** The open text the author is in. */
    at: () => [me.box().closest('[data-block-id]')?.dataset.blockId, me.box().value, me.box().selectionStart],
  };
}

for (const way of ['Enter', 'F2', 'a double click']) {
  test(`${way}: the letters go last in the text, once the app says yes, and writing goes on there`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('h1', way);
    await me.write('xyz');
    await me.all(35);
    deepEqual(me.texts(), ['Lamp notes', 'First!', 'Last']);
    deepEqual([me.at(), me.boxes()], [['h1', 'Lamp notesxyz', 13], ['Lamp notesxyz']]);
    await me.write('!');
    await me.press('Escape');
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [['Lamp notesxyz!', 'First!', 'Last'], []]);
  });

  test(`${way}: it opens after the answer also when nothing is typed meanwhile`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('p2', way);
    deepEqual(me.boxes(), ['First!']);
    await me.all(35);
    deepEqual(me.at(), ['p2', 'Last', 4]);
  });

  test(`${way}: on a no the refused words stay in their text, and the letters go into the other`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('h1', way);
    await me.write('xyz');
    me.fail('no');
    await me.answer();
    me.fail('');
    await later(60);
    deepEqual(me.texts()[0], 'Lamp notes');
    ok(me.boxes().includes('Lamp notesxyz'), me.boxes().join(' | '));
    equal(me.at()[0], 'h1');
    await me.press('Escape');
    await me.all(35);
    // The refused words go again as the page is drawn, or when the author sends them.
    if (me.boxes().length) { me.node('p1').querySelector('textarea').focus(); await me.press('Escape'); }
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [['Lamp notesxyz', 'First!', 'Last'], []]);
  });

  test(`${way}, and Escape before the answer: the text doesn’t open`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('h1', way);
    await me.press('Escape');
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [['Lamp notes', 'First!', 'Last'], []]);
  });

  test(`${way}, letters and Escape before the answer: the letters are kept, and that is said`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('h1', way);
    await me.write('xyz');
    await me.press('Escape');
    match(me.bar(), /Letters are kept/);
    await me.all(35);
    deepEqual(me.at(), ['h1', 'Lamp notesxyz', 13]);
  });

  test(`${way}, and another page before the answer: the letters are named`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('h1', way);
    await me.write('xyz');
    me.editor.section = { ...structuredClone(me.editor.section), blocks: [{ ...BLOCKS[0], heading: 'New' },
      ...structuredClone(BLOCKS.slice(1))] };
    await me.all(35);
    deepEqual(me.texts(), ['New', 'First', 'Last']);
    match(me.bar(), /Not written: “xyz”\. The text it was for is gone\./);
  });

  test(`${way}: the author goes from text to text: the letters of each are stored there`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('h1', way);
    await me.write('x');
    await me.go('p2', way);
    await me.write('y');
    await me.all(35);
    await me.press('Escape');
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [['Lamp notesx', 'First!', 'Lasty'], []]);
  });

  test(`${way} in a block the app went to by itself, while letters wait: the next go there`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('h1', way);
    await me.write('x');
    await later(5); // no press or key is being handled any more
    await me.go('p2', way);
    await me.write('y');
    await me.all(35);
    await me.press('Escape');
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [['Lamp notesx', 'First!', 'Lasty'], []]);
  });

  // A double click there is the open text's own: it marks a word.
  if (way !== 'a double click') test(`${way} in the text that waits itself: the letters go last in it`, async (t) => {
    const me = await open(t);
    await me.sends();
    await me.go('p1', way);
    await me.write('xyz');
    await me.all(35);
    deepEqual(me.at(), ['p1', 'First!xyz', 9]);
  });

  test(`${way}: a template’s words are replaced`, async (t) => {
    const me = await open(t, [BLOCKS[0], BLOCKS[1], { id: 'p2', type: 'paragraph', text: 'Write a paragraph.' }]);
    await me.sends();
    await me.go('p2', way);
    await me.write('xy');
    await me.all(35);
    deepEqual(me.at(), ['p2', 'xy', 2]);
  });

  test(`${way} opens at once when nothing waits`, async (t) => {
    const me = await open(t);
    await me.go('h1', way);
    deepEqual(me.at(), ['h1', 'Lamp notes', 10]);
  });

  test(`${way} in a text that a field fills, or on a locked page, opens nothing, also after the answer`, async (t) => {
    const me = await open(t, [BLOCKS[0], BLOCKS[1],
      { id: 'p2', type: 'paragraph', text: 'Last', binding: { field: 'intro', mode: 'text' } }]);
    await me.sends();
    await me.go('p2', way);
    await me.write('x');
    me.editor.readOnly = true;
    await me.go('h1', way);
    await me.write('y');
    await me.all(35);
    me.editor.readOnly = false;
    await later(60);
    deepEqual([me.texts(), me.boxes()], [['Lamp notes', 'First!', 'Last'], []]);
  });
}

test('Enter when nothing waits opens the text before the key is over, so that the next letter is in it', async (t) => {
  const me = await open(t);
  me.editor.focusBlock('h1');
  await quiet();
  me.box().dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  deepEqual(me.at(), ['h1', 'Lamp notes', 10]);
});

for (const why of ['on a locked page', 'in a text that a field fills']) {
  test(`Enter ${why} before the answer: nothing waits, and the arrow goes on to the next block`, async (t) => {
    const binding = why === 'on a locked page' ? undefined : { field: 'intro', mode: 'text' };
    const me = await open(t, [BLOCKS[1], { id: 'p2', type: 'paragraph', text: 'Next', ...binding && { binding } },
      { id: 'p3', type: 'paragraph', text: 'Last' }]);
    await me.sends();
    me.editor.readOnly = !binding;
    await me.go('p2', 'Enter');
    await me.press('ArrowDown');
    deepEqual([me.editor.selected, me.box()], [['p3'], me.node('p3')]);
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [['First!', 'Next', 'Last'], []]);
  });
}

test('the app goes to a block by itself, and the author writes on: Enter opens nothing there', async (t) => {
  const me = await open(t);
  await me.sends();
  await me.go('h1', 'Enter');
  await me.write('x');
  await later(5);
  me.editor.focusBlock('p2');
  await quiet();
  await me.write('y');
  await me.press('Enter');
  await me.write('z');
  await me.all(35);
  await me.press('Escape');
  await me.all(35);
  deepEqual([me.texts(), me.boxes()], [['Lamp notesxyz', 'First!', 'Last'], []]);
});

test('a whole double click with the mouse: the letters go where it was, and once', async (t) => {
  const me = await open(t), { getComputedStyle } = view;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, me.canvas);
  await me.sends();
  const hand = mouse(view, quiet), at = placeOf(me.canvas, 'h1', 4), words = () => me.node('h1').firstElementChild;
  await hand.click(words(), at);
  await hand.click(words(), at);
  words().dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  await me.write('xy');
  await me.all(35);
  deepEqual([me.at(), me.boxes()], [['h1', 'Lampxy notes', 6], ['Lampxy notes']]);
});

test('Enter under a picture opens its caption, and F2 there opens no text', async (t) => {
  for (const [way, want] of [['Enter', 'A boatxy'], ['F2', undefined]]) {
    const me = await open(t, [BLOCKS[0], BLOCKS[1], { id: 'f1', type: 'figure', src: 'data:,', alt: 'Boat',
      caption: 'A boat' }]);
    await me.sends();
    await me.go('f1', way);
    await me.write('xy');
    await me.all(35);
    equal(me.at()[1], want);
  }
});

test('somebody else changes the text meanwhile: the letters still go last, and no place is spoken of', async (t) => {
  const me = await open(t);
  me.editor.addEventListener('bp-agility:ops', () =>
    ok(me.editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Lamps' } }, 'Changed')), { once: true });
  await me.sends();
  await me.go('h1', 'Enter');
  await me.write('xy');
  await me.all(35);
  deepEqual(me.at(), ['h1', 'Lampsxy', 7]);
  ok(!/Written last/.test(me.bar()), me.bar());
});

test('the author leaves the page before the answer: the letters are stored, last in their text', async (t) => {
  const me = await open(t), field = view.document.createElement('input');
  view.document.body.append(field);
  await me.sends();
  await me.go('h1', 'Enter');
  await me.write('xy');
  field.focus();
  await me.all(35);
  deepEqual([me.texts(), me.boxes()], [['Lamp notesxy', 'First!', 'Last'], []]);
  equal(view.document.activeElement, field);
});

const SEEDS = Number(process.env.SEEDS ?? 30), FROM = Number(process.env.FROM ?? 1);
/** The same numbers for the same seed. @param {number} seed */
function dice(seed) {
  let x = seed * 7919 + 13;
  return (/** @type {number} */ n) => { x = (x * 48271) % 2147483647; return x % n; };
}
/** Each letter is another. @param {number} n */ const letter = (n) => String.fromCharCode(0x4e00 + n);
/** What an author does: a letter, Enter or Escape in a text, or another text, that opens in a way of its own.
 * @param {any} me @param {string[]} done @param {(i: number) => Promise<unknown>} [between] */
async function does(me, done, between) {
  for (const [i, act] of done.entries()) {
    const [what, way] = act.split(':');
    if (way) await me.go(what, way); else await me.press(what);
    await between?.(i);
  }
  await me.all(35);
  if (me.box().localName === 'textarea') await me.press('Escape');
  await me.all(35);
  return [me.texts(), me.boxes()];
}
test('whenever the answers come, the page is as in an app that answers at once', async (t) => {
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const random = dice(seed), me = await open(t), ways = ['Enter', 'F2', 'a double click'];
    /** @type {string[]} */ const done = [];
    let typed = 0;
    const step = async (/** @type {string} */ act) => {
      done.push(act);
      const [what, way] = act.split(':');
      if (way) await me.go(what, way); else await me.press(what);
      while (me.waiting() && !random(4)) { await me.answer(); await later(35); }
    };
    for (let i = 0; i < 26; i++) {
      // A text that is open already takes the author back to all it holds, also what is to be the next paragraph.
      const others = ['h1', 'p1', 'p2'].filter((id) => !me.node(id)?.querySelector('textarea'));
      const inText = me.box().localName === 'textarea', at = random(20);
      if (!i || at < 6) await step(`${others[random(others.length)]}:${ways[random(3)]}`);
      else if (at < 15 || !inText) await step(letter(typed++));
      else await step(at < 18 ? 'Enter' : 'Escape');
      // Where no text is open, or is to open, a letter is none of a text.
      if (done.at(-1) === 'Escape') await step(`${others[random(others.length)]}:${ways[random(3)]}`);
    }
    const slowly = await does(me, []);
    const quick = await open(t);
    quick.editor.accept = undefined;
    const want = await does(quick, done);
    const told = done.join(' ');
    deepEqual(slowly, want, `${seed}: ${told}`);
    const words = slowly[0].join('');
    for (let n = 0; n < typed; n++) equal(words.split(letter(n)).length, 2, `${seed}: ${letter(n)}: ${told}`);
  }
});
