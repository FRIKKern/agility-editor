// An app said no to a text, a step in another block waits for its answer, and the author goes back to the refused text.
// What they type waits for it. The yes draws the page, and the text is put back with its refused words while the app is
// asked for them again. It must not take the caret then: the next letters would go in before those that wait.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, LEFT, mouse } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const WORDS = [['h1', 'Draft'], ['p1', 'Another'], ['p2', 'Third'], ['p3', 'Last']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

/** @param {any} t */
async function page(t) {
  const { getComputedStyle } = view, me = await slow(t, structuredClone(WORDS)), { canvas, editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const hand = mouse(view, quiet);
  const say = async (/** @type {boolean} */ yes) => {
    me.fail(yes ? '' : 'no');
    await me.answer();
    me.fail('');
    await quiet();
  };
  return { ...me, say,
    async write(/** @type {string} */ letters) { for (const letter of letters) await me.press(letter); },
    /** The app says no to `letters` in p2, and to p2 once more as p3 is chosen. p3 is deleted, without an answer. */
    async begin() {
      await me.open('p2');
      await this.write(' too');
      await me.press('Escape');
      await say(false);
      editor.focusBlock('p3');
      await quiet();
      while (me.waiting()) await say(false);
      await me.press('Delete');
      equal(me.waiting(), 1, 'the delete is on its way');
    },
    /** A click in the block, after the last of its words: beside the text, or in it (`on`). */
    async beside(/** @type {string} */ id, on = canvas.querySelector(`[data-block-id="${id}"]`)) {
      const { top } = on.getBoundingClientRect();
      await hand.click(on, { x: LEFT + 200, y: top + 5 });
    } };
}

/** @type {Record<string, (me: Awaited<ReturnType<typeof page>>) => Promise<unknown>>} */
const BACK = {
  'with ArrowUp and Enter': async (me) => { await me.press('ArrowUp'); await me.press('Enter'); },
  'with a click beside its box': (me) => me.beside('p2') };
for (const [how, yes, first] of /** @type {const} */ ([['with ArrowUp and Enter', true, ' he'],
  ['with a click beside its box', false, '']])) {
  const back = BACK[how];
  test(`back in a refused text ${how} while a delete waits, ${first ? 'letters before' : 'and letters only after'
  } the yes to it, then a ${yes ? 'yes' : 'no'}: they stand as they were typed`, async (t) => {
    const me = await page(t), all = `Third too${first}llo`;
    await me.begin();
    await back(me);
    await me.write(first);
    await me.say(true);
    deepEqual([me.boxes(), me.waiting()], [['Third too'], 1], 'in sight, and asked for again');
    await me.write('llo');
    await me.say(yes);
    await later(60);
    deepEqual(me.caret(), ['p2', all, all.length, all.length]);
    await me.press('Escape');
    await me.all(40);
    deepEqual([me.texts(), me.boxes()], [['Draft', 'Another', all], []]);
  });
}

/** The app says no to `letters` in `id`, and to whatever it is asked for on the way there.
 * @param {Awaited<ReturnType<typeof page>>} me @param {string} id @param {string} letters */
async function refuse(me, id, letters) {
  me.editor.focusBlock(id);
  await quiet();
  while (me.waiting()) await me.say(false);
  await me.press('Enter');
  await me.write(letters);
  await me.press('Escape');
  while (me.waiting()) await me.say(false);
}

test('back in a refused text while another one waits, and the no comes: the caret is in it at once', async (t) => {
  const me = await page(t);
  await refuse(me, 'p2', ' too');
  me.editor.focusBlock('p3');
  await quiet();
  while (me.waiting()) await me.say(false);
  await me.press('Enter');
  await me.write('!');
  await me.press('Escape');
  await me.beside('p2');
  await me.say(true);
  deepEqual([me.boxes(), me.caret()], [['Third too'], ['p2']], 'asked for again, and the click waits');
  await me.say(false);
  // Before the next look at whether the app has answered. Esc gave the click up, and the letter went nowhere.
  await me.press('Escape');
  await me.write('x');
  deepEqual(me.caret(), ['p2', 'Third toox', 10, 10]);
  await me.all(40);
  await me.press('Escape');
  await me.all(40);
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another', 'Third toox', 'Last!'], []]);
});

test('three refused texts, a click beside one of them, and the app says yes at once: the author writes on there',
  async (t) => {
    const me = await page(t);
    await refuse(me, 'h1', '1');
    await refuse(me, 'p1', '2');
    await refuse(me, 'p2', '3');
    let rev = 9;
    me.editor.accept = async () => ({ rev: String(++rev) });
    await me.beside('p1');
    await later(60);
    await me.write('xy');
    await me.press('Escape');
    await later(60);
    deepEqual([me.texts(), me.boxes()], [['Draft1', 'Another2xy', 'Third3', 'Last'], []]);
  });

test('a text that was sent again closes with the author in it: the block has the focus, and letters are named',
  async (t) => {
    const me = await page(t);
    await refuse(me, 'h1', ' mine');
    me.editor.focusBlock('p3');
    await quiet();
    while (me.waiting()) await me.say(false);
    await me.press('Enter');
    await me.write('!');
    await me.press('Escape');
    // A click in it: the author goes on there after the yes.
    await me.beside('p3', me.box());
    await me.say(true);
    equal(me.caret()[0], 'p3');
    equal(me.waiting(), 1, 'h1 is asked for again');
    await me.press('Enter');
    await me.say(true);
    await later(60);
    deepEqual([me.boxes(), me.caret()], [[], ['p3']]);
    await me.write('ab');
    equal(me.said().includes('“ab” was not written: no text is open.'), true, me.said());
  });
