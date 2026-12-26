// While a block is carried in an article the others make room for it, and the place it will get stands open. No words
// lie under what is in the hand, the open place lies behind none, and what is carried past goes over it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { article, openRoom } from '../test-support/held-room.mjs';

const HOME = 'b0,b1,b2,b3,b4,b5';
const inside = (/** @type {any} */ a, /** @type {any} */ b) => a.top < b.bottom - 0.01 && b.top < a.bottom - 0.01;

/** b2 and b5 are pictures. The heights: a short text beside a tall picture, and the other way round.
 * @type {[string, string[], number[]][]} */
const HANDS = [['a text', ['b1'], [80, 80, 80, 80, 80, 80]],
  ['a text past a tall picture', ['b1'], [80, 60, 420, 80, 80, 80]],
  ['a tall picture past short texts', ['b2'], [80, 60, 420, 40, 60, 80]], ['two that stand together', ['b1', 'b2'],
    [80, 60, 90, 80, 80, 80]]];

for (const [what, ids, high] of HANDS) {
  test(`${what}: nothing of the others lies under it, and the open place is behind nothing`, async (t) => {
    const page = openRoom(t, 6, { high }), { top } = page.band(ids[0]), x = 300, y = top + 20;
    page.editor.select(ids);
    await page.take(ids[0], x, y);
    let turns = 0, was = '';
    // Down, up past where it was, and home. Every pixel but few.
    for (const [from, to] of [[4, 330], [330, -170], [-170, 0]]) {
      for (let dy = from; from < to ? dy <= to : dy >= to; dy += 7 * Math.sign(to - from)) {
        await page.move(x, y + dy);
        const card = page.card(), others = page.others(ids);
        for (const each of others) {
          ok(each.over || !inside(each, card), `${dy}: ${JSON.stringify(each)} under ${JSON.stringify(card)}`);
          equal(each.seen, !each.over, `${dy}: ${each.id} is seen once`);
        }
        const place = page.place();
        if (place) for (const each of others) {
          ok(!inside(each, place), `${dy}: ${JSON.stringify(each)} on ${JSON.stringify(place)}`);
        }
        // Those that stand on the same side never stand on each other.
        const sorted = others.toSorted((a, b) => a.top - b.top);
        for (const [i, each] of sorted.entries()) if (i) ok(each.top >= sorted[i - 1].bottom, `${dy}: ${each.id}`);
        const now = sorted.map(({ id }) => id).join() + String(place?.top);
        if (page.running.length) {
          turns++;
          equal(place, null, `${dy}: no place while they are on their way`);
          await page.rest();
          ok(page.place(), `${dy}: and then it is there`);
          deepEqual(page.others(ids).filter(({ over, seen }) => over || !seen), [], 'none is left over the hand');
        }
        was = now;
      }
    }
    ok(turns >= 4, `it turned ${turns} times, last ${was}`);
    deepEqual(page.lines(), [], 'and no line');
    await page.letGo(x, y);
    await page.rest();
    deepEqual([page.order(), page.left()], [HOME, []]);
  });
}

test('the place is as large as the block, and is where the block lands', async (t) => {
  const high = [80, 60, 200, 80, 80, 80];
  for (const dy of [120, 230, 0, -60]) {
    const page = openRoom(t, 6, { high }), { top } = page.band('b1');
    page.editor.select(['b1']);
    await page.take('b1', 300, top + 20);
    await page.move(300, top + 30);
    await page.move(300, top + 20 + dy);
    await page.rest();
    const place = page.place();
    ok(place);
    await page.letGo(300, top + 20 + dy);
    const now = page.band('b1');
    deepEqual([place.top, place.bottom], [now.top, now.top + now.high], `${dy}: ${page.order()}`);
    page.editor.remove();
  }
});

test('what it is carried past goes over it, words on paper of their own, and back when the hand turns', async (t) => {
  const own = /** @type {any} */ (article(6));
  own.blocks[2] = { id: 'b2', type: 'paragraph', text: 'Words' };
  const page = openRoom(t, 6, { page: own }), { top } = page.band('b1');
  const over = () => page.others(['b1']).flatMap((each) => each.over ? [each.id] : []);
  page.editor.select(['b1']);
  await page.take('b1', 300, top + 20);
  await page.move(300, top + 30);
  deepEqual(over(), []);
  await page.move(300, top + 70);
  deepEqual(over(), ['b2']);
  const layer = page.editor.querySelector('[data-past]'), hand = page.editor.querySelector('[data-held]');
  ok(layer.compareDocumentPosition(hand) & 2 && layer.style.zIndex === hand.style.zIndex, 'over the hand');
  ok(layer.querySelector('[data-block-id=b2]').previousElementSibling, 'on paper');
  equal(page.canvas.querySelector('[data-block-id=b2]').style.opacity, '0');
  await page.move(300, top + 40);
  deepEqual(over(), ['b2'], 'one picture of it, on its way back');
  equal(layer.children.length, 1);
  await page.rest();
  deepEqual(over(), []);
  // They glide from where they were, by numbers: each from as far as it had come.
  await page.move(300, top + 70);
  const [keys] = page.running.filter(({ id }) => id === 'b2').map((one) => one.keys);
  ok(/translate\(0px, 1\d\dpx\)/.test(keys[0].transform), keys[0].transform);
  await page.letGo(300, top + 70);
  equal(page.order(), 'b0,b2,b1,b3,b4,b5');
});

test('with words in it that aren’t stored a block is higher than out of sight, and its place is too', async (t) => {
  const page = openRoom(t, 6, { tall: { b1: 40, b3: 20 } }), { top } = page.band('b1');
  page.editor.select(['b1']);
  await page.take('b1', 300, top + 20);
  await page.move(300, top + 30);
  await page.move(300, top + 200);
  await page.rest();
  const place = page.place();
  await page.letGo(300, top + 200);
  equal(page.order(), 'b0,b2,b3,b1,b4,b5');
  const now = page.band('b1');
  deepEqual(place, { top: now.top, bottom: now.top + 120 });
});

test('with less motion asked for nothing moves by itself: the line shows where it lands', async (t) => {
  const page = openRoom(t, 6, { calm: true }), { top } = page.band('b1');
  page.editor.select(['b1']);
  await page.take('b1', 300, top + 20);
  for (const dy of [30, 70]) await page.move(300, top + 20 + dy);
  deepEqual([page.running.length, page.lines().length, page.place()], [0, 1, null]);
  ok(page.node('b1').style.outline.includes('dashed'));
  deepEqual(page.others(['b1']).map(({ top: at }) => at), [108, 268, 348, 428, 508]);
  await page.letGo(300, top + 90);
  deepEqual([page.running.length, page.order(), page.left()], [0, 'b0,b2,b1,b3,b4,b5', []]);
});

test('blocks with another between them have main’s line, and none makes room', async (t) => {
  const page = openRoom(t, 6), { top } = page.band('b1');
  page.editor.select(['b1', 'b3']);
  await page.take('b1', 300, top + 20);
  for (const dy of [30, 70]) await page.move(300, top + 20 + dy);
  deepEqual([page.running.length, page.lines().length, page.place()], [0, 1, null]);
  await page.letGo(300, top + 90);
  await page.rest();
  deepEqual([page.order(), page.left()], ['b0,b2,b1,b3,b4,b5', []]);
});
