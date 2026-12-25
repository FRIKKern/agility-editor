// In Chrome: a text is open, and another block is carried past it and let go. The page stands still, so the block is
// where the author let it go. The browser's own scroll anchoring held the open text instead, and took the page along by
// the height of the block. Measured by the canvas' top edge, right after the drop and half a second later.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import {
  byFinger, DOWN, HELD, HIGH, landed, LOOSE, moved, past, path, PICTURE, plain, rect, start, still, TEXT, TOP, UP,
  WORDS,
} from '../test-support/drop-in-sight.mjs';
import { carry, editor, node, OPTIONS } from '../test-support/held-page.mjs';
import { take } from '../test-support/held-size.mjs';
import { query, until } from '../test-support/look-tab.mjs';

const ALT = 1;
// It takes a new order, as an app does under contract 0.2. One under 0.1 is only asked for a place on the grid: there
// the picture is laid over the text, and the order stays.
const APP = `(() => { window.answers = []; let rev = 100; ${editor}.contract = '0.2';
  ${editor}.accept = () => new Promise((yes, no) => answers.push((well) =>
    well ? yes({ rev: String(++rev), field_revs: {} }) : no(new Error('No')))); })()`;

for (const [width, way, hand] of /** @type {[number, number, 'mouse' | 'handle' | 'finger'][]} */ ([
  [390, UP, 'mouse'], [390, DOWN, 'mouse'], [1440, UP, 'mouse'], [1440, DOWN, 'mouse'], [1440, UP, 'handle'],
  [390, UP, 'finger'], [390, DOWN, 'finger']])) {
  test(`at ${width} px a picture carried ${way === UP ? 'up' : 'down'} past an open text by ${hand} stays in sight`,
    OPTIONS, async (t) => {
      const me = await start(t, width, way), { evaluate, mouse, order } = me, words = await evaluate(WORDS);
      const { from, to } = await path(me, way, hand === 'handle');
      const letGo = hand === 'finger' ? await byFinger(me, from, to)
        : (await carry(me, from, to, 10), () => mouse('mouseReleased', to));
      equal(await evaluate(`!!${node(past(way))}.querySelector('${TEXT}')`), true, 'the text is open at the drop');
      const was = await evaluate(TOP);
      await letGo();
      await until(order, (now) => now === moved(PICTURE, way));
      await still(t, me, was);
      await landed(me);
      deepEqual(await evaluate(WORDS), words, 'every word is as it was');
    });
}

test('words just written in the open text are stored, and the page stands still', OPTIONS, async (t) => {
  const me = await start(t, 390, UP), { evaluate, mouse, order, send } = me;
  await send('Input.insertText', { text: 'Warm. ' });
  const { from, to } = await path(me, UP);
  await carry(me, from, to, 10);
  const was = await evaluate(TOP);
  await mouse('mouseReleased', to);
  await until(order, (now) => now === moved(PICTURE, UP));
  await still(t, me, was);
  await landed(me);
  ok(await evaluate(`${editor}.section.blocks.find((b) => b.id === 'b13').text.includes('Warm. ')`));
});

test('in an app where the page scrolls in a box of its own it stands still too', OPTIONS, async (t) => {
  const me = await start(t, 390, UP, { own: true }), { evaluate, mouse, order } = me;
  const low = Math.min(HIGH - 130, await evaluate(`${query('main')}.${rect}.bottom`));
  const { from, to } = await path(me, UP, false, low);
  await carry(me, from, to, 10);
  const was = await evaluate(TOP);
  await mouse('mouseReleased', to);
  await until(order, (now) => now === moved(PICTURE, UP));
  await still(t, me, was);
  await landed(me, low);
});

for (const answer of ['yes', 'no', 'yes, and the page is drawn before it']) {
  test(`an app answers late: ${answer}`, OPTIONS, async (t) => {
    const me = await start(t, 390, UP, { app: APP }), { evaluate, mouse, order } = me;
    const early = answer.includes('drawn');
    const { from, to } = await path(me, UP);
    await carry(me, from, to, 10);
    const was = await evaluate(TOP);
    await mouse('mouseReleased', to);
    await until(() => evaluate('answers.length'), (n) => n === 1);
    await pause(300);
    deepEqual(await evaluate(`[${HELD}, ${LOOSE}]`), [1, 'none'], 'while the app thinks');
    if (early) await evaluate(`${editor}.refreshValues(); true`);
    if (early) await pause(300);
    await evaluate(`answers.shift()(${answer !== 'no'}); true`);
    if (early) {
      // Then it has landed before the answer. How far the page goes is told, and not held against it.
      await until(order, (now) => now === moved(PICTURE, UP));
      await pause(500);
      t.diagnostic(`drawn before the answer: the canvas went ${(await evaluate(TOP) - was).toFixed(1)} px`);
    } else await still(t, me, was);
    equal(await order(), answer === 'no' ? plain.join() : moved(PICTURE, UP));
    await until(() => evaluate(LOOSE), (now) => now === '');
  });
}

for (const [how, end] of /** @type {[string, (me: any) => Promise<any>][]} */ ([
  ['Escape', ({ key }) => key('Escape')],
  ['somebody else’s step', async ({ evaluate }) => ok(await evaluate(
    `${editor}.apply({ op: 'patch-block', id: 'b20', set: { text: 'Theirs.' } }, 'Changed')`))]])) {
  test(`${how} while it is carried: it goes home, and the browser may hold the page as ever`, OPTIONS, async (t) => {
    const me = await start(t, 390, UP), { evaluate, mouse, order } = me, { from, to } = await path(me, UP);
    await carry(me, from, to, 10);
    const was = await evaluate(TOP);
    await end(me);
    await mouse('mouseReleased', to);
    await still(t, me, was);
    deepEqual([await order(), await evaluate(`given.includes('none')`)], [plain.join(), false]);
  });
}

for (const copy of [false, true]) {
  test(`no text is open, and what stands after the page is in sight: a paragraph is ${copy ? 'copied' : 'moved'}`,
    OPTIONS, async (t) => {
      const me = await start(t, 1440, UP, { open: false }), { evaluate, mouse, order, spot, paint } = me;
      await evaluate(`scrollTo({ top: document.documentElement.scrollHeight - innerHeight - 30,
        behavior: 'instant' })`);
      await pause(300);
      ok(await evaluate(`${query('#proof-label')}.${rect}.top < innerHeight`), 'the proof is in sight');
      // Moved, it goes past the one above it. A copy of the last one goes below it, and the page grows.
      const id = copy ? 'b29' : 'b28', from = { ...await spot(id), ...copy && { modifiers: ALT } };
      const by = await evaluate(copy ? `${node(id)}.${rect}.height + 20`
        : `(() => { const r = ${node('b27')}.${rect};
          return (r.top + r.bottom) / 2 - ${node(id)}.${rect}.top - 6; })()`);
      await mouse('mousePressed', from, 1);
      for (const part of [0.3, 0.7, 1]) {
        await mouse('mouseMoved', { ...from, y: from.y + by * part }, 1);
        await paint();
      }
      const was = await evaluate(TOP);
      await mouse('mouseReleased', { ...from, y: from.y + by });
      await until(order, (now) => copy ? now.split(',').length === 31 : now === moved(id, UP));
      equal(await evaluate(`given.includes('none')`), false);
      await still(t, me, was);
    });
}

// The pull of a size has a letGo of its own (src/canvas/size-in-hand.js) and is not mended here. By reading the page
// can jump there too, where another block is chosen while a text is still open, as one whose words were refused.
test('a picture above an open text is let go smaller: the page stands still', {
  ...OPTIONS, todo: 'the pull of a size may jump the same way, and is a piece of its own' }, async (t) => {
  const me = await start(t, 390, DOWN), { evaluate, mouse } = me, from = await take(me, PICTURE, 'se');
  equal(await evaluate(`!!${node(past(DOWN))}.querySelector('${TEXT}')`), true, 'the text is still open');
  const to = { x: from.x - 120, y: from.y - 40 }, size = `JSON.stringify(${editor}.section.layout.frames)`;
  const old = await evaluate(size);
  await carry(me, from, to, 10);
  const was = await evaluate(TOP);
  await mouse('mouseReleased', to);
  await until(() => evaluate(size), (now) => now !== old);
  await still(t, me, was);
});
