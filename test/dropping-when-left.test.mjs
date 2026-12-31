// A lifted block that is dropped because the author leaves it, or goes on by an arrow at once, in an app that takes its
// time to answer (`accept`): the page says that it waits, as after Enter, and what the answer was.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { later, slow, view } from '../test-support/slow-app.mjs';

const ASKED = 'Dropping Paragraph “Draft”. The page waits for an answer.';
const DROPPED = 'Dropped Paragraph “Draft”', NO = 'Could not move Paragraph “Draft”. No room';
const TEXTS = [['h1', 'Draft'], ['p1', 'Another paragraph'], ['p2', 'A third']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

/** `h1` is lifted and moved, and everything a screen reader gets from then on is kept. @param {any} t */
async function lifted(t) {
  const me = await slow(t, structuredClone(TEXTS)), { editor, canvas } = me;
  const outside = view.document.createElement('button'), { section } = editor;
  // Each in the article's column, so that Shift+Down chooses more of them.
  Object.assign(section.layout.frames.wide.places, { p1: { area: [2, 5, 3, 21] }, p2: { area: [3, 5, 4, 21] } });
  editor.section = section;
  editor.after(outside);
  editor.focusBlock('h1');
  canvas.querySelector('[data-block-id=h1]').focus();
  await later(70);
  await me.key(' ');
  await me.key('ArrowRight');
  await later(70);
  /** @type {string[]} */ const ever = [];
  const watch = new view.MutationObserver((changes) => {
    for (const { target, addedNodes } of changes) {
      const { slot } = /** @type {any} */ (target).dataset;
      if (slot !== 'agility-status' && slot !== 'agility-said-aloud') continue;
      for (const { textContent } of addedNodes) if (textContent) ever.push(textContent);
    }
  });
  watch.observe(editor, { childList: true, subtree: true });
  t.after(() => watch.disconnect());
  return { ...me, outside, ever,
    bar: () => [...editor.querySelector('[data-slot=agility-said-line]').children].filter((at) => !at.hidden)
      .map((at) => at.firstElementChild.textContent) };
}
/** @typedef {Awaited<ReturnType<typeof lifted>>} Lifted */

/** Each way to leave it, and where the author is then. */
/** @type {[string, (me: Lifted) => unknown, (me: Lifted) => unknown][]} */ const WAYS = [
  ['left for a button outside, as Tab does', (me) => me.outside.focus(), (me) => me.outside],
  ['left with focusBlock', (me) => me.editor.focusBlock('p2'), (me) => me.canvas.querySelector('[data-block-id=p2]')],
  ['dropped with Space, and an arrow at once', async (me) => { await me.key(' '); await me.key('ArrowDown'); },
    (me) => me.canvas.querySelector('[data-block-id=p1]')]];

for (const [way, leave, at] of WAYS.slice(2)) {
  const there = (/** @type {Lifted} */ me) => equal(me.box().closest('[data-block-id], button'), at(me));

  test(`${way}: a yes after 300 ms`, async (t) => {
    const me = await lifted(t);
    me.editor.accept = async () => { await later(300); return { rev: '7' }; };
    await leave(me);
    await later(200);
    deepEqual([me.bar(), me.ever], [[ASKED], [ASKED]]);
    await later(250);
    deepEqual([me.bar(), me.ever], [[DROPPED], [ASKED, DROPPED]]);
    there(me);
  });

  test(`${way}: a no after 250 ms`, async (t) => {
    const me = await lifted(t), was = structuredClone(TEXTS);
    me.editor.accept = async () => { await later(250); throw new Error('No room'); };
    await leave(me);
    await later(200);
    deepEqual([me.bar(), me.ever], [[ASKED], [ASKED]]);
    await later(250);
    deepEqual([me.bar(), me.ever], [[NO], [ASKED, NO]]);
    equal(me.editor.section.layout.frames.wide.places.h1.area[1], 5, 'it is where it was');
    deepEqual(me.texts(), was.map(({ text }) => text));
    there(me);
  });
}

for (const [way, leave] of WAYS) {
  test(`${way}: an answer that is there at once is all that is said`, async (t) => {
    const me = await lifted(t);
    me.editor.accept = async () => ({ rev: '7' });
    await leave(me);
    await later(300);
    deepEqual(me.ever, [DROPPED]);
  });
}

test('left for a button outside: no answer', async (t) => {
  const me = await lifted(t);
  me.outside.focus();
  await later(2500);
  deepEqual([me.waiting(), me.bar(), me.ever], [1, [ASKED], [ASKED]], 'said once, and it stands');
  equal(me.box(), me.outside);
});

test('something newer stands in the bar: it stays, and the drop is read out', async (t) => {
  const me = await lifted(t);
  await me.key(' ');
  await me.key('ArrowDown', { shiftKey: true });
  const newer = me.bar();
  equal(/2 blocks selected/.test(newer[0]), true, newer[0]);
  await later(300);
  deepEqual([me.bar(), me.ever.filter((said) => said === ASKED)], [newer, [ASKED]]);
});

test('an alert the author has just been given isn’t cut off', async (t) => {
  const me = await lifted(t);
  await me.key(' ');
  await me.key('Delete');
  const newer = me.bar();
  equal(/^Wait for the save/.test(newer[0]), true, newer[0]);
  await later(300);
  deepEqual([me.bar(), me.ever.at(-1)], [newer, newer[0]]);
});

test('a text outside that is written in at once keeps its focus and its letters', async (t) => {
  const me = await lifted(t), box = view.document.createElement('textarea');
  me.editor.after(box);
  await me.key(' ');
  box.focus();
  await me.type('ab');
  await later(300);
  await me.type('c');
  deepEqual([me.box() === box, box.value, me.ever.filter((said) => said === ASKED)], [true, 'abc', [ASKED]]);
});

test('the page is replaced, and the same block is dropped again: it is read once', async (t) => {
  const me = await lifted(t), page = me.editor.section;
  await me.key(' ');
  me.editor.section = page;
  me.editor.focusBlock('h1');
  me.canvas.querySelector('[data-block-id=h1]').focus();
  await me.key(' ');
  await me.key('ArrowRight');
  me.ever.length = 0;
  await me.key(' ');
  await later(400);
  deepEqual([me.bar(), me.ever.filter((said) => said === ASKED)], [[ASKED], [ASKED]]);
});

test('the page is replaced at once: nothing is said to wait', async (t) => {
  const me = await lifted(t), page = me.editor.section;
  await me.key(' ');
  me.editor.section = page;
  await later(300);
  deepEqual([me.bar(), me.ever], [[], []]);
});
