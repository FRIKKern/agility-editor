// The keys of somebody who writes, at random, in an app that takes its time to answer (`accept`). The page must end up
// as in an app that answers at once. And whatever else happens meanwhile, no letter goes without a word.
import assert from 'node:assert/strict';
import test from 'node:test';
import { draw, mouse } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const SEEDS = Number(process.env.SEEDS ?? 12), FROM = Number(process.env.FROM ?? 1);
/** The same numbers for the same seed. @param {number} seed */
function dice(seed) {
  let x = seed * 7919 + 13;
  return (/** @type {number} */ n) => { x = (x * 48271) % 2147483647; return x % n; };
}
/** Each letter is another. @param {number} n */ const letter = (n) => String.fromCharCode(0x4e00 + n);

/** @param {any} t @param {number} seed @param {boolean} waits */
async function writes(t, seed, waits) {
  const me = await slow(t), random = dice(seed), answers = dice(seed + 1000), done = [];
  if (!waits) me.editor.accept = undefined;
  let typed = 0;
  const type = async (/** @type {number} */ count) => { while (count--) await me.press(letter(typed++)); };
  /** The text is left, and another is opened, once the app has answered. */
  const open = async (/** @type {string} */ id) => {
    await me.all(1);
    if (me.box().localName === 'textarea') await me.key('Escape');
    await me.all(1);
    await me.open(id);
  };
  await open('p1');
  for (let i = 0; i < 25; i++) {
    const at = random(20);
    done.push(at);
    if (at < 8) await type(1 + at % 4);
    else if (at < 14) await me.press('Enter');
    else if (at < 16) {
      const box = me.box();
      if (box.selectionStart) box.setSelectionRange(box.selectionStart - 1, box.selectionStart - 1);
    } else if (at < 17) { await type(2); await me.press('Backspace'); } else await open(['h1', 'p1'][at % 2]);
    if (waits) for (let n = Math.max(0, answers(4) - 1); n--;) await me.answer();
  }
  await open('p1');
  await me.key('Escape');
  await me.all(1);
  return { page: me.texts().join(' ¶ '), open: me.boxes(), done: done.join(' ') };
}
for (let seed = FROM; seed < FROM + SEEDS; seed++) {
  test(`the page is the same as in an app that answers at once: ${seed}`, async (t) => {
    const now = await writes(t, seed, false), then = await writes(t, seed, true);
    assert.equal(then.page, now.page, then.done);
    assert.deepEqual(then.open, []);
  });
}

// `quick`: the author clicks on in other texts, or goes somewhere else, before the app has answered the last click.
for (const quick of [false, true]) for (let seed = FROM; seed < FROM + SEEDS; seed++) {
  test(`no letter goes without a word, whatever happens${quick ? ', at once' : ''}: ${seed}`, async (t) => {
    const { getComputedStyle } = view;
    t.after(() => { view.getComputedStyle = getComputedStyle; });
    const me = await slow(t), random = dice(seed), { canvas, editor } = me, done = [], hand = mouse(view, quiet);
    draw(view, canvas, { most: 400 });
    const button = view.document.createElement('button');
    view.document.body.append(button);
    let typed = 0, told = '';
    /** Goes to another text while the app thinks, and writes there at once. */
    const click = async (/** @type {string} */ id) => {
      const blocks = [...canvas.querySelectorAll('[data-block-id]')];
      const node = blocks.find((at) => at.dataset.blockId === id);
      const words = node.querySelector('textarea') ?? node.firstElementChild;
      await hand.click(words, { x: 170 + 10 * random(8), y: 200 * blocks.indexOf(node) + 5 });
      done.push(`click ${id}`, letter(typed));
      await me.press(letter(typed++));
      if (!quick) await me.all(35);
    };
    const steps = /** @type {[string, () => unknown][]} */ ([
      ['Enter', () => me.press('Enter')], ['Enter', () => me.press('Enter')], ['Escape', () => me.press('Escape')],
      ['Ctrl+Enter', () => me.press('Enter', { ctrlKey: true })], ['yes', () => me.answer()],
      ['yes', () => me.answer()], ['yes', () => me.answer()],
      ['no', async () => { me.fail('no'); await me.answer(); me.fail(''); }],
      ['drawn again', () => editor.refreshValues()], ['click p1', () => click('p1')], ['click h1', () => click('h1')],
      ['somewhere else', () => button.focus()]]);
    await click('p1');
    for (let i = 0; i < 40; i++) {
      const at = random(steps.length + 10), step = steps[at];
      if (step) { done.push(step[0]); await step[1](); } else {
        // Where no text is open, a letter is no word of a text.
        if (me.box().localName !== 'textarea') await click('p1');
        done.push(letter(typed));
        await me.press(letter(typed++));
      }
      await later(random(3) ? 1 : 35);
      told += me.said();
    }
    // Many quick clicks are as many steps, one after another.
    for (let i = 0; i < 3 || (i < 12 && me.waiting()); i++) { await me.all(35); told += me.said(); }
    assert.equal(me.waiting(), 0, done.join(' '));
    const words = [...me.texts(), ...me.boxes()].join(' ¶ ');
    for (let n = 0; n < typed; n++) {
      // What is stored in a text that is open too is there twice, in that text.
      const there = words.includes(letter(n)) || told.includes(letter(n));
      assert.ok(there, `${letter(n)} went: ${done.join(' ')} ⇒ ${words}`);
    }
    for (const text of [me.texts().join(''), me.boxes().join('')]) for (let n = 0; n < typed; n++) {
      assert.ok(text.split(letter(n)).length < 3, `${letter(n)} twice: ${done.join(' ')} ⇒ ${words}`);
    }
  });
}

const [HEADING, TEXT] = [{ id: 'h1', type: 'heading', heading: 'Title' }, { type: 'paragraph', text: 'First' }];
const PAGES = /** @type {[string, any[]][]} */ ([['a text', [{ ...TEXT, id: 'h1' }, { ...TEXT, id: 'p1' }]],
  ['the title', [{ ...HEADING, level: 1 }, { ...TEXT, id: 'p1' }]],
  ...['', 'Write a paragraph.', 'First'].map((text) => [`a heading over “${text}”`,
    [{ ...HEADING, level: 2 }, { ...TEXT, id: 'p1', text }, { ...TEXT, id: 'p2' }]])]);
for (const [name, blocks] of PAGES) test(`from ${name}: every letter is there once, in the order it was written`,
  async (t) => {
    for (let seed = FROM; seed < FROM + SEEDS * 8; seed++) {
      const me = await slow(t, structuredClone(blocks)), random = dice(seed), done = [];
      let typed = 0;
      await me.open('h1');
      // Most begin by finishing the first text, as that is where the page is asked where the next letters go.
      for (let i = 0; i < 14; i++) {
        if (me.box().localName !== 'textarea') {
          await me.all(1);
          const last = me.editor.section.blocks.find((/** @type {any} */ at) =>
            typed && (at.text ?? at.heading).includes(letter(typed - 1)));
          if (me.box().localName !== 'textarea') { done.push('opened'); await me.open(last?.id ?? 'h1'); }
        }
        const at = !i ? 0 : i < 2 && random(4) ? 8 + random(2) : random(12);
        const key = at < 5 ? letter(typed++) : at < 9 ? 'Enter' : at < 10 ? 'Escape' : '';
        done.push(key || 'yes');
        if (key) await me.press(key, at === 8 ? { ctrlKey: true } : {}); else await me.answer();
        if (random(2)) await later(1);
      }
      await me.all(1);
      if (me.box().localName === 'textarea') await me.key('Escape');
      await me.all(1);
      const words = me.texts().join(' ¶ '), all = Array.from({ length: typed }, (_, n) => letter(n)).join('');
      assert.equal(words.replace(/[\x00-\xff¶]/g, ''), all, `${seed}: ${done.join(' ')} ⇒ ${words}`);
    }
  });
