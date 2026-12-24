// "Title" and "Start writing" stand where nothing is written yet. A click there, or the first letter on the chosen
// block, opens the text. Before an app has answered a step (`accept`) it can't open, so what is typed is kept, and goes
// into it when it opens (key-opens-late.test.mjs has the texts with words).
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const page = (heading = '', text = '') => [{ id: 'h1', type: 'heading', level: 1, heading },
  { id: 'p1', type: 'paragraph', text }];

/** @param {any} t @param {any[]} blocks */
async function open(t, blocks) {
  const me = await slow(t, blocks), { canvas, editor } = me, { getComputedStyle } = view, hand = mouse(view, quiet);
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  /** A letter that opens a text goes into it: the browser puts it where focus is after the key. */
  const press = async (/** @type {string} */ key) => {
    const from = me.box(), { defaultPrevented } = await me.press(key);
    const opened = me.box() !== from && from.localName !== 'textarea' && me.box().localName === 'textarea';
    if (opened && !defaultPrevented && [...key].length === 1) await me.type(key);
  };
  const write = async (/** @type {string} */ letters) => { for (const letter of letters) await press(letter); };
  return { ...me, node, press, write,
    bar: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((/** @type {HTMLElement} */ at) => !at.closest('[hidden]')).map((at) => at.textContent.trim()).join(' '),
    /** Goes to the empty block. With 'a click' its text opens; else it is chosen, and waits for the first letter. */
    async go(/** @type {string} */ id, /** @type {string} */ way) {
      if (way === 'a click') await hand.click(node(id).firstElementChild, placeOf(canvas, id, 1));
      else { editor.focusBlock(id); await quiet(); }
      if (way === 'Enter') await me.press('Enter');
    },
    at: () => [me.box().closest('[data-block-id]')?.dataset.blockId, me.box().value, me.box().selectionStart],
  };
}

for (const way of ['a click', 'the first letter']) for (const [name, id, other] of [['Title', 'h1', 'p1'],
  ['Start writing', 'p1', 'h1']]) {
  /** A step in the other text is on its way: `Hey`. @param {any} t */
  const sent = async (t) => {
    const me = await open(t, id === 'h1' ? page('', 'He') : page('He'));
    equal(me.node(id).dataset.sample !== undefined, true, `${name} stands there`);
    await me.open(other);
    await me.write('y');
    await me.press('Escape');
    equal(me.waiting(), 1);
    await me.go(id, way);
    return me;
  };
  const texts = (/** @type {string} */ words, there = 'Hey') => id === 'h1' ? [words, there] : [there, words];

  test(`${way} in “${name}”: the letters are in it once the app says yes, and writing goes on there`, async (t) => {
    const me = await sent(t);
    await me.write('xyz');
    await me.all(35);
    deepEqual([me.at(), me.texts(), me.boxes()], [[id, 'xyz', 3], texts(''), ['xyz']]);
    await me.write('!');
    await me.press('Escape');
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [texts('xyz!'), []]);
    me.undo();
    await me.all(35);
    deepEqual(me.texts(), texts(''), 'one Undo takes back what was written there');
  });

  test(`${way} in “${name}”: on a no the refused words stay in their text, and the letters go into this`, async (t) => {
    const me = await sent(t);
    await me.write('xyz');
    me.fail('no');
    await me.answer();
    me.fail('');
    await later(60);
    deepEqual(me.texts(), texts('', 'He'));
    deepEqual([me.at()[0], me.boxes().sort()], [id, ['Hey', 'xyz']]);
    await me.press('Escape');
    await me.all(35);
    if (me.boxes().length) { me.node(other).querySelector('textarea').focus(); await me.press('Escape'); }
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [texts('xyz'), []]);
  });

  test(`${way} in “${name}”, letters and Escape before the answer: they are kept, and that is said`, async (t) => {
    const me = await sent(t);
    await me.write('xyz');
    await me.press('Escape');
    match(me.bar(), /Letters are kept/);
    await me.all(35);
    deepEqual(me.at(), [id, 'xyz', 3]);
  });

  test(`${way} in “${name}”, and another page before the answer: the letters are named`, async (t) => {
    const me = await sent(t);
    await me.write('xyz');
    me.editor.section = { ...structuredClone(me.editor.section), blocks: page('New', 'page') };
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [['New', 'page'], []]);
    match(me.bar(), /Not written: “xyz”\. The text it was for is gone\./);
  });

  test(`${way} in “${name}”, and then on: the letters are stored, and the focus isn’t taken`, async (t) => {
    const me = await sent(t), field = view.document.createElement('input');
    view.document.body.append(field);
    await me.write('xyz');
    field.focus();
    await me.all(35);
    deepEqual([me.texts(), me.boxes()], [texts('xyz'), []]);
    equal(view.document.activeElement, field);
  });

  for (const end of ['Escape after the answer', 'Escape before the answer', 'nothing more']) {
    test(`${way} in “${name}”, nothing typed and ${end}: it stays empty, with no step of its own`, async (t) => {
      const me = await sent(t);
      if (end === 'Escape before the answer') await me.press('Escape');
      await me.all(35);
      const opens = way === 'a click' && end !== 'Escape before the answer';
      deepEqual(me.boxes(), opens ? [''] : []);
      if (end === 'Escape after the answer') await me.press('Escape'); else me.box().blur();
      await me.all(35);
      deepEqual([me.texts(), me.boxes(), me.waiting()], [texts(''), [], 0]);
      ok(me.node(id).dataset.sample !== undefined, `${name} stands there again`);
      me.undo();
      await me.all(35);
      deepEqual(me.texts(), texts('', 'He'), 'the last step is the one before');
    });
  }

  test(`${way} in “${name}” when nothing waits opens it at once`, async (t) => {
    const me = await open(t, id === 'h1' ? page('', 'He') : page('He'));
    await me.go(id, way);
    await me.write('xy');
    deepEqual(me.at(), [id, 'xy', 2]);
  });

  test(`${way} in “${name}” on a locked page opens nothing, also after the answer`, async (t) => {
    const me = await sent(t);
    await me.press('Escape');
    me.editor.readOnly = true;
    await me.go(id, way);
    await me.write('xy');
    await me.all(35);
    me.editor.readOnly = false;
    await later(60);
    deepEqual([me.texts(), me.boxes()], [texts(''), []]);
  });
}

test('from the open title straight to “Start writing”, as on a new page: both are written', async (t) => {
  const me = await open(t, page());
  await me.go('h1', 'a click');
  await me.write('Hey');
  await me.go('p1', 'a click');
  equal(me.waiting(), 1, 'the title is on its way');
  await me.write('First words');
  await me.press('Backspace');
  await me.all(35);
  deepEqual([me.at(), me.texts()], [['p1', 'First word', 10], ['Hey', '']]);
  await me.press('Escape');
  await me.all(35);
  deepEqual([me.texts(), me.boxes()], [['Hey', 'First word'], []]);
});

test('the answer comes as the author has chosen the next empty block: their next letter goes there', async (t) => {
  const me = await open(t, page());
  await me.go('h1', 'a click');
  await me.write('Hey');
  await me.go('p1', 'a click');
  await me.write('First');
  me.editor.focusBlock('h1');
  await quiet();
  await me.answer();
  await later(35);
  equal(me.box(), me.node('h1'), 'no text opens over the block they chose');
  await me.all(35);
  deepEqual([me.texts(), me.boxes()], [['Hey', 'First'], []]);
  equal(me.box(), me.node('h1'));
});

test('words that are pasted on the chosen block are kept too, and a letter that is composed is told of', async (t) => {
  for (const pasted of [true, false]) {
    const me = await open(t, page('He'));
    await me.open('h1');
    await me.write('y');
    await me.press('Escape');
    await me.go('p1', 'the first letter');
    if (pasted) {
      const event = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { files: [], getData: () => 'From elsewhere' } });
      me.box().dispatchEvent(event);
      ok(event.defaultPrevented);
    } else {
      await me.press('Dead');
      match(me.bar(), /Write it again/);
    }
    await me.write('!');
    await me.all(35);
    deepEqual(me.at(), pasted ? ['p1', 'From elsewhere!', 15] : ['p1', '!', 1]);
  }
});

test('a space on the chosen block picks it up, as ever', async (t) => {
  const me = await open(t, page('He'));
  await me.open('h1');
  await me.write('y');
  await me.press('Escape');
  await me.go('p1', 'the first letter');
  await me.press(' ');
  await me.all(35);
  deepEqual([me.texts(), me.boxes()], [['Hey', ''], []]);
});

const SEEDS = Number(process.env.SEEDS ?? 40), FROM = Number(process.env.FROM ?? 1);
/** The same numbers for the same seed. @param {number} seed */
function dice(seed) {
  let x = seed * 7919 + 13;
  return (/** @type {number} */ n) => { x = (x * 48271) % 2147483647; return x % n; };
}
/** Each letter is another. @param {number} n */ const letter = (n) => String.fromCharCode(0x4e00 + n);
const act = async (/** @type {any} */ me, /** @type {string} */ what) => {
  const [id, way] = what.split(':');
  if (way) await me.go(id, way); else await me.press(what);
};
const ends = async (/** @type {any} */ me) => {
  await me.all(35);
  if (me.box().localName === 'textarea') await me.press('Escape');
  await me.all(35);
  return [me.texts(), me.boxes()];
};
test('whenever the answers come, the page is as in an app that answers at once', async (t) => {
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const blocks = [...page(), { id: 'p2', type: 'paragraph', text: 'Last' }];
    const random = dice(seed), me = await open(t, structuredClone(blocks)), done = /** @type {string[]} */ ([]);
    const empty = new Set(['h1', 'p1']);
    let typed = 0;
    const step = async (/** @type {string} */ what) => {
      done.push(what);
      await act(me, what);
      while (me.waiting() && !random(4)) { await me.answer(); await later(35); }
    };
    let last = '';
    /** Another text, and a letter in it. An empty one opens in all three ways, one with words with Enter here. */
    const goes = async () => {
      // Where the page itself has gone on to a block that waits, choosing it is no change, and Enter isn't for it.
      const others = ['h1', 'p1', 'p2'].filter((id) => id !== last && !me.node(id)?.querySelector('textarea')
        && me.node(id) !== view.document.activeElement);
      if (!others.length) return;
      last = others[random(others.length)];
      await step(`${last}:${empty.has(last) ? ['a click', 'the first letter', 'Enter'][random(3)] : 'Enter'}`);
      empty.delete(last);
      await step(letter(typed++));
    };
    await goes();
    for (let i = 0; i < 16; i++) {
      const at = random(10);
      if (at < 4) await goes();
      else if (at < 9 || me.box().localName !== 'textarea') await step(letter(typed++));
      else { await step('Escape'); await goes(); }
    }
    const slowly = await ends(me), quick = await open(t, structuredClone(blocks)), told = `${seed}: ${done.join(' ')}`;
    quick.editor.accept = undefined;
    for (const what of done) await act(quick, what);
    deepEqual(slowly, await ends(quick), told);
    for (let n = 0; n < typed; n++) equal(slowly[0].join('').split(letter(n)).length, 2, `${letter(n)}, ${told}`);
  }
});
