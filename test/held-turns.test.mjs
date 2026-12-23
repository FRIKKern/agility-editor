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
    for (const [dx, dy] of [[30, 200], [80, 200], [80, 40], [80, 200], [80, 40]]) {
      await page.move(x + dx, y + dy);
      seen.push(page.shown());
    }
    match(seen[0], /^line \d+$/);
    deepEqual(seen, [seen[0], seen[0], 'frame 200px', seen[0], 'frame 200px']);
    await page.letGo(x + 80, y + 40);
    equal(page.order(), was[0]);
    equal(page.editor.section.layout.frames.wide.places[id].area[1], 8, 'as far to the side as the frame showed');
    page.editor.undo();
    await page.take(id, x, y);
    await page.move(x + 30, y + 200);
    await page.move(x + 20, y + 10);
    equal(page.shown(), 'nothing');
    await page.letGo(x + 20, y + 10);
    deepEqual([page.order(), page.places()], was, 'and nothing shown is nothing stored');
  });
}

test('a hand that turns as it will: what is shown is what is stored', async (t) => {
  let seed = 5;
  const chance = (/** @type {number} */ n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor(seed / 65536) % n;
  };
  const kinds = { line: 0, frame: 0, nothing: 0 };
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
      at = [x + (chance(2) ? 0 : chance(200) - 100), chance(3) ? 101 + chance(foot - 102)
        : Math.min(foot, Math.max(1, y + chance(60) - 30))];
      await page.move(at[0], at[1]);
    }
    const shown = page.shown(), [kind, line] = shown.split(' '), said = `round ${round}: ${shown}`;
    await page.letGo(at[0], at[1]);
    kinds[/** @type {keyof typeof kinds} */ (kind)]++;
    if (kind === 'line') {
      const over = edges.filter(({ top, high: tall }) => top + tall <= Number(line) + 1).map((each) => each.id);
      const rest = (/** @type {boolean} */ before) => ids.filter((each) => !some.includes(each)
        && over.includes(each) === before);
      equal(page.order(), [...rest(true), ...ids.filter((each) => some.includes(each)), ...rest(false)].join(), said);
    } else {
      equal(page.order(), was, said);
      equal(page.places() === places, kind === 'nothing', said);
    }
    page.editor.remove();
  }
  ok(Object.values(kinds).every((n) => n > 4), `each was tried: ${JSON.stringify(kinds)}`);
});

test('after a no from an app the block flies home once, from the hand', async (t) => {
  /** @type {() => void} */ let no = () => {};
  const page = open(t, 6, { accept: () => new Promise((_, fail) => { no = () => fail(new Error('No room')); }) });
  const { top } = page.band('b1'), was = page.order();
  page.editor.select(['b1']);
  await page.take('b1', 300, top + 10);
  await page.move(310, top + 60);
  await page.move(310, top + 250);
  await page.letGo(310, top + 250);
  equal(page.held(), true, 'it waits where it was let go');
  no();
  await sleep(100);
  deepEqual([page.order(), page.held()], [was, false]);
  deepEqual(page.flights.filter(({ id }) => id === 'b1'), [{ id: 'b1', from: 'translate(10px, 240px)' }]);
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
