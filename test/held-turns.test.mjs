// What an author is shown while a block is carried is what is stored when it is let go, also when the hand turns. And
// what ends a drag: an app's no, another button of the mouse.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { open, sleep } from '../test-support/held-article.mjs';

for (const [what, id] of [['a text', 'b1'], ['a picture', 'b2']]) {
  test(`${what} carried down, to the side and back: the line goes when it no longer says where it lands`, async (t) => {
    const page = open(t, 6, { high: [80, 80, 300] }), { top, high } = page.band(id), x = 300, y = top + high - 10;
    const was = [page.order(), page.places()];
    page.editor.select([id]);
    await page.take(id, x, y);
    const seen = [];
    for (const [dx, dy] of [[30, 200], [100, 200], [100, 30], [100, 200], [100, 30], [79, 30]]) {
      await page.move(x + dx, y + dy);
      seen.push(page.shown());
    }
    match(seen[0], /^line \d+$/);
    // Its left side stood at 120, and a column is 30 px wide.
    deepEqual(seen, [seen[0], seen[0], 'side 210', seen[0], 'side 210', 'nothing'], 'and never a frame');
    await page.move(x + 100, y + 30);
    await page.letGo(x + 100, y + 30);
    equal(page.order(), was[0]);
    equal(page.editor.section.layout.frames.wide.places[id].area[1], 8, 'as far to the side as the line showed');
    page.editor.undo();
    await page.take(id, x, y);
    await page.move(x + 30, y + 200);
    // Less than 80 px to the side is a slip of the hand.
    await page.move(x + 79, y + 10);
    equal(page.shown(), 'nothing');
    await page.letGo(x + 79, y + 10);
    deepEqual([page.order(), page.places()], was, 'and nothing shown is nothing stored');
  });
}

test('a hand that turns as it will: what is shown is what is stored', async (t) => {
  let seed = 5;
  const chance = (/** @type {number} */ n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor(seed / 65536) % n;
  };
  const kinds = { line: 0, side: 0, nothing: 0 };
  for (let round = 0; round < 60; round++) {
    const count = 3 + chance(5), high = Array.from({ length: count }, () => [30, 60, 90, 200, 500][chance(5)]);
    const page = open(t, count, { high }), ids = high.map((_, i) => `b${i}`);
    const some = chance(3) ? [ids[chance(count)]] : ids.filter(() => chance(2)), id = some[0];
    if (!id) continue;
    page.editor.select(some);
    const edges = page.bands(), own = page.band(id), x = 200 + chance(200), y = own.top + 3 + chance(own.high - 6);
    const was = page.order(), places = page.places(), foot = Math.min(700, edges.at(-1).top + edges.at(-1).high);
    await page.take(id, x, y);
    let at = [x, y];
    for (let turn = 2 + chance(3); turn; turn--) {
      at = [x + (chance(2) ? 0 : chance(400) - 200), chance(3) ? 101 + chance(foot - 102)
        : Math.min(foot, Math.max(1, y + chance(60) - 30))];
      await page.move(at[0], at[1]);
    }
    const shown = page.shown(), [kind, line] = shown.split(' '), [mark] = page.lines();
    const said = `round ${round}: ${shown}`;
    await page.letGo(at[0], at[1]);
    kinds[/** @type {keyof typeof kinds} */ (kind)]++;
    if (kind === 'line') {
      const next = ids.filter((each) => !some.includes(each));
      next.splice(next.indexOf(ids[Number(mark.place[0])]) + Number(mark.place[1] === 'false'), 0,
        ...ids.filter((each) => some.includes(each)));
      equal(page.order(), next.join(), said);
      // Where it stood was that place, or as near it as can be seen.
      const at = edges[Number(mark.place[0])], real = at.top + (mark.place[1] === 'false' ? at.high : 0);
      ok(Math.abs((mark.top + mark.bottom) / 2 - Math.max(0, Math.min(real, 768))) < 4, said);
    } else {
      equal(page.order(), was, said);
      equal(page.places() === places, kind === 'nothing', said);
      // The first of them is where the line stood.
      if (kind === 'side') {
        equal(30 * (page.editor.section.layout.frames.wide.places[id].area[1] - 1), Number(line), said);
      }
    }
    page.editor.remove();
  }
  ok(Object.values(kinds).every((n) => n > 4), `each was tried: ${JSON.stringify(kinds)}`);
});

/** Carries a block and lets it go: the block the line stood at and whether it was over it, and the order.
 * @param {ReturnType<typeof open>} page
 * @param {string} id @param {number} into where it is held, in px from its top @param {number} dy how far */
async function carry(page, id, into, dy) {
  const { top } = page.band(id), was = page.order();
  await page.take(id, 300, top + into);
  await page.move(300, top + into + dy);
  const shown = page.lines().map(({ place }) => place.join(' ')).join() || 'nothing';
  await page.letGo(300, top + into + dy);
  const order = page.order();
  if (order !== was) page.editor.undo();
  equal(page.order(), was);
  return [shown, order];
}

test('a tall block passes the ones beside it by its edge in front, wherever the hand holds it', async (t) => {
  // The window is 768 px high.
  for (const tall of [390, 1200]) {
    const page = open(t, 5, { high: [80, 80, tall, 80, 80] }), home = 'b0,b1,b2,b3,b4';
    page.editor.select(['b2']);
    for (const into of [10, 195, 380]) {
      for (const [dy, line, order] of /** @type {const} */ ([[39, 'nothing', home], [41, '3 false',
        'b0,b1,b3,b2,b4'], [121, '4 false', 'b0,b1,b3,b4,b2'], [-39, 'nothing', home],
        [-41, '1 true', 'b0,b2,b1,b3,b4'], [-121, '0 true', 'b2,b0,b1,b3,b4']])) {
        deepEqual(await carry(page, 'b2', into, dy), [line, order], `${tall} px, held at ${into}, carried ${dy}`);
      }
    }
    page.editor.remove();
  }
});

test('several that stand together go by the edges of all of them, and one apart comes along', async (t) => {
  const page = open(t, 6);
  page.editor.select(['b1', 'b2']);
  for (const id of ['b1', 'b2']) {
    deepEqual((await carry(page, id, 40, 39))[1], 'b0,b1,b2,b3,b4,b5');
    deepEqual((await carry(page, id, 40, 41))[1], 'b0,b3,b1,b2,b4,b5');
    deepEqual((await carry(page, id, 40, -41))[1], 'b1,b2,b0,b3,b4,b5');
  }
  page.editor.select(['b1', 'b3']);
  deepEqual((await carry(page, 'b1', 40, 41))[1], 'b0,b2,b1,b3,b4,b5');
  deepEqual((await carry(page, 'b3', 40, 41))[1], 'b0,b2,b4,b1,b3,b5');
});

test('a page that scrolls under a still hand carries the block, and never flickers', async (t) => {
  const page = open(t, 5), { top } = page.band('b1'), seen = [];
  page.editor.select(['b1']);
  await page.take('b1', 300, top + 40);
  await page.move(300, top + 60);
  for (const by of [19, 2, -2, 2]) {
    await page.scroll(by);
    seen.push(page.shown().split(' ')[0]);
  }
  deepEqual(seen, ['nothing', 'line', 'nothing', 'line']);
  await page.letGo(300, top + 60);
  equal(page.order(), 'b0,b2,b1,b3,b4');
});

test('a block lands, then flies home once from its new place after a no', async (t) => {
  /** @type {() => void} */ let no = () => {};
  const page = open(t, 6, { accept: () => new Promise((_, fail) => { no = () => fail(new Error('No room')); }) });
  const { top } = page.band('b1'), was = page.order();
  page.editor.select(['b1']);
  await page.take('b1', 300, top + 10);
  await page.move(310, top + 60);
  await page.move(310, top + 250);
  await page.letGo(310, top + 250);
  deepEqual([page.held(), page.node('b1').style.gridRow, page.order()], [false, '5 / 6', was]);
  no();
  await sleep(100);
  deepEqual([page.order(), page.held()], [was, false]);
  // The words, and the sheet they lie on.
  deepEqual(page.flights.filter(({ id }) => id === 'b1'), ['10px, 0px', '0px, 240px'].flatMap(delta =>
    ['p', 'div'].map(what => ({ id: 'b1', what, from: 'translate(' + delta + ')' }))));
});

test('while blocks glide their own paper is away, so none hides the words of another', async (t) => {
  for (const [dy, glide] of /** @type {const} */ ([[130, ['b1', 'b2', 'b3']], [20, ['b1']]])) {
    const page = open(t, 6), { top } = page.band('b1');
    page.editor.select(['b1']);
    await page.take('b1', 300, top + 10);
    await page.move(300, top + 10 + dy);
    await page.letGo(300, top + 10 + dy);
    deepEqual([...page.clear].sort(), glide);
    page.editor.remove();
  }
});

test('another button of the mouse, or none, sends the block home, and nothing is stored', async (t) => {
  for (const buttons of [3, 2, 0]) {
    const page = open(t, 6), { top } = page.band('b1'), was = page.order();
    await page.take('b1', 300, top + 10);
    await page.move(310, top + 250);
    equal(page.held(), true);
    await page.move(310, top + 250, { buttons });
    equal(page.held(), false, `${buttons}`);
    await page.move(310, top + 330);
    await page.letGo(310, top + 330);
    deepEqual([page.order(), page.held()], [was, false]);
    page.editor.remove();
  }
});
