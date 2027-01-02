// The card a block lies on in the hand and as it lands: never blank, never two, and nothing shows the block's frame or
// its handles before all the blocks are at rest. The same for the ones that go past it, over the hand. All is told by
// what is seen, and not by what is in the page.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { AIR, article, openRoom, quiet, sleep, view } from '../test-support/held-room.mjs';

/** One sheet, whole, under what the block shows, and as far out from it as it should be. */
const CARD = [{ left: -16, top: AIR - 12, seen: 1, under: true }];
const KINDS = { 'a picture': { type: 'figure', src: 'https://a.example/a.png', alt: 'A', caption: 'Under it' },
  'a form': { type: 'form', title: 'Join', submitLabel: 'Send', fields: [{ id: 'e', type: 'email', label: 'Email' }] },
  'a table': { type: 'table', head: ['Route', 'Hours'], rows: [['Coast', '4']] },
  'a text': { type: 'paragraph', text: 'Words' } };

/** Takes `id` by what is seen of it, and carries it. @param {any} page @param {string} id @param {number[][]} by */
async function carry(page, id, by) {
  const { left, top } = page.node(id).firstElementChild.getBoundingClientRect(), x = left + 40, y = top + 10;
  await page.take(id, x, y);
  for (const [dx, dy] of by) await page.move(x + dx, y + dy);
  const [dx, dy] = by[by.length - 1];
  return { x: x + dx, y: y + dy };
}
const escape = (/** @type {any} */ page) => page.node('b1')
  .dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

for (const [what, block] of Object.entries(KINDS)) for (const z of [-1, 0, 3]) {
  test(`${what} on layer ${z} is seen on its paper, in the hand and as it lands`, async (t) => {
    const own = /** @type {any} */ (article(6));
    own.blocks[2] = { id: 'b2', ...block };
    own.layout.frames.wide.places.b2.z = z;
    const page = openRoom(t, 6, { page: own }), at = await carry(page, 'b2', [[0, 5], [10, 90]]);
    equal(page.node('b2').style.zIndex, `${z}`);
    deepEqual(page.inHand('b2'), CARD);
    await page.letGo(at.x, at.y);
    equal(page.order(), 'b0,b1,b3,b2,b4,b5');
    deepEqual(page.looks('b2').paper, CARD);
    await page.rest();
    deepEqual(page.left(), []);
  });
}

test('let go right at its place it lies on paper, without its frame, till the one it passed is there', async (t) => {
  const page = openRoom(t, 6);
  page.editor.select(['b1']);
  const at = await carry(page, 'b1', [[0, 30], [0, 80]]);
  // The other one has half its way to go.
  page.pass(100);
  await page.letGo(at.x, at.y);
  equal(page.order(), 'b0,b2,b1,b3,b4,b5');
  const glide = page.running.filter(({ keys }) => keys[0].transform).map(({ id }) => id);
  ok(glide.includes('b2') && !glide.includes('b1'), `the others glide: ${glide}`);
  for (const ms of [0, 100, 99]) {
    page.pass(ms);
    const { paper, frame, line, handles } = page.looks('b1');
    deepEqual([paper, frame, line], [CARD, 'transparent', 'transparent']);
    ok(handles.length && handles.every((/** @type {number} */ seen) => seen === 0), `${handles}`);
  }
  page.pass(51);
  const { paper: [{ seen }], frame } = page.looks('b1');
  deepEqual([seen, frame], [0.5, 'coming'], 'the one goes as the other comes');
  await page.rest();
  const { paper, handles, ...own } = page.looks('b1');
  deepEqual([paper, own], [[], { frame: 'own', line: 'own' }]);
  ok(handles.every((/** @type {number} */ each) => each === 1));
});

test('let go where it was taken, with nothing on its way, it gets no paper', async (t) => {
  const page = openRoom(t, 6), at = await carry(page, 'b1', [[0, 30], [0, 0]]);
  await page.letGo(at.x, at.y);
  deepEqual([page.running, page.looks('b1').paper, page.left()], [[], [], []]);
});

test('the six dots wait as the other handles do', async (t) => {
  const { getClientRects } = view.Range.prototype;
  view.Range.prototype.getClientRects = /** @type {any} */ (() => []);
  t.after(() => { view.Range.prototype.getClientRects = getClientRects; });
  const page = openRoom(t, 6), { top } = page.band('b1');
  page.editor.select(['b1']);
  await page.hand.over(page.node('b1').firstElementChild, { x: 300, y: top + 20 });
  const at = await carry(page, 'b1', [[0, 5], [10, 20]]);
  await page.letGo(at.x, at.y);
  ok(page.node('b1').querySelector('[data-grip]'), 'they are there');
  page.pass(199);
  deepEqual([...new Set(page.looks('b1').handles)], [0]);
  page.pass(51);
  deepEqual([...new Set(page.looks('b1').handles)], [0.5]);
});

for (const [id, what] of [['b1', 'a text'], ['b2', 'a picture']]) {
  test(`${what} that is taken again while it lands lies on one paper, and leaves its place open`, async (t) => {
    const page = openRoom(t, 6), rest = page.node(id).firstElementChild.getBoundingClientRect().top;
    page.editor.select([id]);
    await carry(page, id, [[0, 30], [10, 80]]);
    escape(page);
    await sleep(40);
    deepEqual(page.looks(id).paper.length, 1);
    page.pass(100);
    equal(page.node(id).firstElementChild.getBoundingClientRect().top, rest + 40, 'half way home');
    const at = await carry(page, id, [[0, 5]]);
    deepEqual(page.inHand(id), CARD);
    const { top, high } = page.band(id);
    deepEqual(page.place(), { top, bottom: top + high });
    deepEqual(page.looks(id).paper, [], 'no paper is left on the page');
    page.pass(200);
    deepEqual(page.inHand(id), CARD);
    await page.letGo(at.x, at.y);
    deepEqual(page.looks(id).paper, CARD);
    await page.rest();
    deepEqual(page.left(), []);
  });
}

test('the paper goes also when something ends its animation', async (t) => {
  const page = openRoom(t, 6);
  await carry(page, 'b1', [[0, 30], [10, 80]]);
  escape(page);
  await sleep(40);
  deepEqual(page.looks('b1').paper, CARD);
  for (const one of [...page.running]) one.cancel();
  await quiet();
  deepEqual([page.looks('b1').paper, page.left()], [[], []]);
});

test('taken again while all are on their way home, the others stand and pass as after a rest', async (t) => {
  /** What is seen as b1 is carried past b2. @type {any[]} */ const seen = [];
  for (const again of [false, true]) {
    const page = openRoom(t, 6), { top } = page.band('b1');
    page.editor.select(['b1']);
    if (again) {
      await carry(page, 'b1', [[0, 30], [0, 80]]);
      page.pass(150);
      escape(page);
      await sleep(40);
      deepEqual(page.looks('b2').paper, CARD, 'it lands on paper too: it is on its way past');
      page.pass(100);
      ok(page.node('b2').firstElementChild.getBoundingClientRect().top < page.band('b2').top + AIR, 'and isn’t home');
    }
    await page.take('b1', 300, top + 20);
    for (const dy of [5, 70]) await page.move(300, top + 20 + dy);
    deepEqual(page.inHand('b2', 'past'), CARD, 'one paper');
    await page.rest();
    seen.push([page.others(['b1']), page.place()]);
    await page.letGo(300, top + 90);
    await page.rest();
    deepEqual([page.order(), page.left()], ['b0,b2,b1,b3,b4,b5', []]);
    page.editor.remove();
  }
  deepEqual(seen[1], seen[0]);
});
