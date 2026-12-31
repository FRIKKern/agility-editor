// A click on "Title" or "Start writing" while an app hasn't answered the last step yet (`accept`), and no text is open:
// the click waits, as one in a text with words does, and what is typed meanwhile goes into the text as it opens.
import { deepEqual, doesNotMatch, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const TITLE = { id: 'h1', type: 'heading', level: 1, heading: '' }, START = { id: 'p1', type: 'paragraph', text: '' };
const LAST = { id: 'p2', type: 'paragraph', text: 'Last' };

/** A new page with one step the app hasn't answered: the last paragraph has other words. No text is open.
 * @param {any} t @param {any[]} [blocks] */
async function asked(t, blocks = [TITLE, START, LAST]) {
  const { getComputedStyle } = view, me = await slow(t, blocks), { canvas, editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const at = (/** @type {string} */ id) => ({ on: node(id).firstElementChild, place: placeOf(canvas, id, 1) });
  editor.apply({ op: 'patch-block', id: 'p2', set: { text: 'Last one' } }, 'Changed');
  await quiet();
  deepEqual([me.waiting(), me.boxes()], [1, []]);
  return { ...me, node, at,
    /** @param {string} id @param {string} [by] */
    async click(id, by = 'mouse') {
      const { on, place } = at(id);
      await mouse(view, quiet, by).click(on, place);
    },
    async keys(/** @type {string} */ letters) { for (const letter of letters) await me.press(letter); },
    unsaid: () => doesNotMatch(me.said(), /not written/) };
}

const BOTH = /** @type {[string, string, string[]][]} */ ([['h1', 'Title', ['abcd', '', 'Last one']],
  ['p1', 'Start writing', ['', 'abcd', 'Last one']]]);
for (const [by, [id, name, want]] of /** @type {const} */ ([['touch', BOTH[1]]])) {
  test(`${by} on ${name}: it opens after the yes, with what was typed`, async (t) => {
    const me = await asked(t);
    await me.click(id, by);
    await me.keys('ab');
    deepEqual(me.boxes(), [], 'nothing opens before the app has answered');
    await me.answer();
    await later(40);
    deepEqual([me.boxes(), me.caret()], [['ab'], [id, 'ab', 2, 2]]);
    await me.keys('cd');
    me.unsaid();
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [want, []]);
  });
}

test('a screen reader’s own press, which has no place: the same', async (t) => {
  const me = await asked(t);
  me.at('h1').on.dispatchEvent(new view.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
  await quiet();
  await me.keys('ab');
  await me.answer();
  await later(40);
  deepEqual(me.caret(), ['h1', 'ab', 2, 2]);
  me.unsaid();
});

test('the app says no to the step: the text opens all the same', async (t) => {
  const me = await asked(t);
  await me.click('h1');
  await me.keys('ab');
  me.fail('no');
  await me.answer();
  await later(40);
  me.fail('');
  deepEqual([me.texts(), me.caret()], [['', '', 'Last'], ['h1', 'ab', 2, 2]]);
  me.unsaid();
});

test('Title and then Start writing, quickly: each gets its own letters', async (t) => {
  for (const [first, second] of /** @type {[string, string][]} */ ([['ab', 'cd'], ['', 'cd']])) {
    const me = await asked(t);
    await me.click('h1');
    await me.keys(first);
    await me.click('p1');
    await me.keys(second);
    await me.all(40);
    equal(me.caret()[0], 'p1');
    me.unsaid();
    await me.key('Escape');
    await me.all(40);
    deepEqual([me.texts(), me.boxes()], [[first, second, 'Last one'], []]);
  }
});

test('Title twice: the letters after the second click go on after the first', async (t) => {
  const me = await asked(t);
  for (const letters of ['ab', 'cd']) {
    await me.click('h1');
    await me.keys(letters);
  }
  await me.all(40);
  deepEqual(me.caret(), ['h1', 'abcd', 4, 4]);
  me.unsaid();
});

test('Esc before the answer, with nothing typed: the text stays closed', async (t) => {
  const me = await asked(t);
  await me.click('h1');
  await me.key('Escape');
  await me.answer();
  await later(40);
  deepEqual([me.boxes(), me.texts()], [[], ['', '', 'Last one']]);
});

test('the author goes on to a field outside: the letters are stored, and the field keeps the focus', async (t) => {
  const me = await asked(t), field = view.document.createElement('input');
  view.document.body.append(field);
  await me.click('h1');
  await me.keys('ab');
  field.focus();
  await me.all(40);
  deepEqual([me.texts(), me.boxes()], [['ab', '', 'Last one'], []]);
  equal(view.document.activeElement, field);
});

test('the app deletes the text as it answers: the letters are named, and go nowhere else', async (t) => {
  const me = await asked(t), { editor } = me;
  editor.addEventListener('bp-agility:ops', () => editor.apply({ op: 'remove-block', id: 'p1' }, 'App'),
    { once: true });
  await me.click('p1');
  await me.keys('ab');
  await me.all(40);
  match(me.said(), /Not written: “ab”/);
  deepEqual([me.texts(), me.boxes()], [['', 'Last one'], []]);
});

test('a drag, a locked page and a block filled from a field: nothing waits', async (t) => {
  const drag = await asked(t), { on, place } = drag.at('h1'), hand = mouse(view, quiet);
  await hand.down(on, place);
  hand.send(drag.canvas, 'pointermove', { ...place, x: place.x + 20 }, { buttons: 1 });
  await hand.up(drag.canvas, { ...place, x: place.x + 20 });
  await drag.all(40);
  deepEqual(drag.boxes(), [], 'a drag');

  const locked = await asked(t);
  locked.editor.readOnly = true;
  await quiet();
  await locked.click('h1');
  await locked.keys('ab');
  locked.editor.readOnly = false;
  await locked.all(40);
  deepEqual([locked.boxes(), locked.texts()], [[], ['', '', 'Last one']], 'a locked page');

  const filled = await asked(t, [{ ...TITLE, binding: { field: 'title' } }, START, LAST]);
  await filled.click('h1');
  await filled.keys('ab');
  await filled.all(40);
  deepEqual([filled.boxes(), filled.texts()[0]], [[], ''], 'filled from a field');
});
