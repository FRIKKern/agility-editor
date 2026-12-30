// The card that carried words lie on, in the hand and as they land: never two, and nothing shows the block's frame or
// its handles before all the blocks are at rest. All is told by what is seen, and not by what is in the page.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { seen, slide } from '../src/canvas/glide.js';
import { AIR, article, openRoom, quiet, sleep, view } from '../test-support/held-room.mjs';

/** One sheet, whole, under what the block shows, and as far out from it as it should be. */
const CARD = [{ left: -16, top: AIR - 12, seen: 1, under: true }];
const KINDS = { 'a picture': { type: 'figure', src: 'https://a.example/a.png', alt: 'A', caption: 'Under it' },
  'a form': { type: 'form', title: 'Join', submitLabel: 'Send', fields: [{ id: 'e', type: 'email', label: 'Email' }] },
  'a table': { type: 'table', head: ['Route', 'Hours'], rows: [['Coast', '4']] },
  'an action': { type: 'action', label: 'Read more', href: 'https://a.example/' },
  'a text': { type: 'paragraph', text: 'Words' },
  'a list': { type: 'list', items: [{ text: 'One' }, { text: 'Two' }] } };
/** Words have it, and nothing else. @param {string} what */
const cardOf = (what) => what === 'a text' || what === 'a list' ? CARD : [];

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
  const card = cardOf(what);
  test(`${what} on layer ${z} ${card.length ? 'is seen on its paper' : 'has no paper'}, in the hand and as it lands`,
    async (t) => {
      const own = /** @type {any} */ (article(6));
      own.blocks[2] = { id: 'b2', ...block };
      own.layout.frames.wide.places.b2.z = z;
      const page = openRoom(t, 6, { page: own }), at = await carry(page, 'b2', [[0, 5], [10, 90]]);
      equal(page.node('b2').style.zIndex, `${z}`);
      deepEqual(page.inHand('b2'), card);
      await page.letGo(at.x, at.y);
      equal(page.order(), 'b0,b1,b3,b2,b4,b5');
      deepEqual(page.looks('b2').paper, card);
      await page.rest();
      deepEqual(page.left(), []);
    });
}

for (const words of ['', 'My next line']) {
  test(`a text with a new one begun under it${words && ', and words in that'}: held over other words it lies on paper`,
    async (t) => {
      const page = openRoom(t, 6, { accept: () => ({ rev: '2', field_revs: {} }) });
      const enter = () => view.document.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown',
        { key: 'Enter', bubbles: true, cancelable: true }));
      page.editor.focusBlock('b3');
      enter();
      const first = page.node('b3').querySelector('textarea');
      first.setSelectionRange(first.value.length, first.value.length);
      enter();
      await quiet();
      const next = page.node('b3').querySelectorAll(':scope > p')[1]?.querySelector('textarea');
      ok(next, 'the new one is under it, in the same block');
      if (words) {
        next.setRangeText(words, 0, 0, 'end');
        next.dispatchEvent(new view.Event('input', { bubbles: true }));
      }
      await carry(page, 'b3', [[0, 5], [10, 80]]);
      deepEqual(page.inHand('b3'), CARD);
      escape(page);
      await sleep(40);
      deepEqual(page.looks('b3').paper, CARD);
      await page.rest();
      deepEqual(page.left(), []);
      equal(page.node('b3').firstElementChild.textContent, 'Words of 3');
      if (words) equal(next.isConnected && next.value, words);
    });
}

/** The same page where a block can go anywhere, and a frame shows where. @param {object} block as b2 */
function free(block) {
  const { layout: { article: _, ...layout }, ...own } = /** @type {any} */ (article(6));
  own.blocks[2] = { id: 'b2', ...block };
  return { ...own, layout };
}

// One column is 30 px. To the right the right side is outside the editor, and to the left the left one.
for (const [what, block] of Object.entries(KINDS)) for (const dx of [22, 30, 38, -22, -30, -38]) {
  test(`${what} taller than the window, ${dx} px to the side on a free grid that is wider than the editor: the side of `
    + 'the frame that is on the page is seen', async (t) => {
    const page = openRoom(t, 6, { page: free(block), high: [80, 80, 1300, 80, 80, 80],
      sees: dx > 0 ? [0, 500] : [200, 720] });
    await page.scroll(460);
    const { top, high } = page.band('b2');
    ok(top < -100 && top + high > view.innerHeight + 100, 'its upper and lower edge are out of sight');
    await page.take('b2', 300, 400);
    for (const x of [Math.sign(dx) * 5, dx]) await page.move(300 + x, 400);
    const ghost = page.canvas.querySelector('[data-slot=agility-ghost]');
    equal(parseFloat(ghost.style.left), dx > 0 ? 150 : 90, 'one column to the side');
    deepEqual(page.framed('b2'), dx > 0 ? [3, 0] : [0, 3]);
    await page.letGo(300 + dx, 400);
    await page.rest();
    deepEqual(page.left(), []);
  });
}

test('the frame over the hand is cut where the page is, by the editor’s edges and by the bars over it', async (t) => {
  const page = openRoom(t, 6, { page: free(KINDS['a text']), high: [80, 80, 1300, 80, 80, 80], head: 40, foot: 30,
    sees: [0, 500] });
  await page.scroll(460);
  const { top, high } = page.band('b2');
  await page.take('b2', 300, 400);
  for (const x of [5, 30]) await page.move(300 + x, 400);
  const { style } = page.editor.querySelector('[data-above] > [data-ahead]');
  equal(style.clipPath, `inset(${40 - top}px 130px ${top + high - view.innerHeight + 30}px -2px)`);
});

// `overflow` is how the editor has it: 'auto' where the page is wider than it, and 'clip' where it isn't.
for (const [what, overflow, high, end] of /** @type {const} */ ([
  ['is cut over the scrollbar of an editor that scrolls', 'auto', 600, 602],
  ['is cut at the bar that stands over that scrollbar', 'auto', 760, view.innerHeight - 30],
  ['goes on under the box of an editor that doesn’t scroll', 'clip', 600, view.innerHeight - 30]])) {
  test(`the frame over the hand ${what}`, async (t) => {
    const page = openRoom(t, 6, { page: free(KINDS['a text']), high: [80, 80, 1300, 80, 80, 80], foot: 30,
      sees: [0, 500] });
    page.editor.style.overflowX = overflow;
    Object.defineProperties(page.editor, { clientTop: { value: 2 }, clientHeight: { value: high } });
    await page.scroll(460);
    const band = page.band('b2');
    ok(band.top + band.high > view.innerHeight, 'its lower edge is under all of them');
    await page.take('b2', 300, 400);
    for (const x of [5, 30]) await page.move(300 + x, 400);
    const { style } = page.editor.querySelector('[data-above] > [data-ahead]');
    equal(style.clipPath, `inset(${-band.top}px 130px ${band.top + band.high - end}px -2px)`);
  });
}

test('the frame goes when the block is let go, also while an app has not answered', async (t) => {
  const page = openRoom(t, 6, { page: free(KINDS['a text']), accept: () => new Promise(() => {}) });
  const frames = () => page.editor.querySelectorAll('[data-ahead], [data-slot=agility-ghost]').length;
  const { x, y } = await carry(page, 'b2', [[5, 0], [30, 0], [60, 0]]);
  equal(frames(), 2, 'on the page, and over the hand');
  await page.letGo(x, y);
  deepEqual([page.held(), frames()], [true, 0]);
});

test('let go right at its place it lies on paper, without its frame, till the one it passed is there', async (t) => {
  const page = openRoom(t, 6);
  page.editor.select(['b1']);
  const at = await carry(page, 'b1', [[0, 30], [0, 80]]);
  await page.letGo(at.x, at.y);
  equal(page.order(), 'b0,b2,b1,b3,b4,b5');
  deepEqual([...new Set(page.running.filter(({ keys }) => keys[0].transform).map(({ id }) => id))], ['b2'],
    'only the other one glides');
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

for (const [id, what, card] of /** @type {const} */ ([['b1', 'a text', CARD], ['b2', 'a picture', []]])) {
  test(`${what} that is taken again while it lands has no paper left, and leaves its dashed line`, async (t) => {
    const page = openRoom(t, 6), rest = page.node(id).firstElementChild.getBoundingClientRect().top;
    page.editor.select([id]);
    await carry(page, id, [[0, 30], [10, 80]]);
    escape(page);
    await sleep(40);
    deepEqual(page.looks(id).paper, card);
    page.pass(100);
    equal(page.node(id).firstElementChild.getBoundingClientRect().top, rest + 40, 'half way home');
    const at = await carry(page, id, [[0, 5]]);
    deepEqual(page.inHand(id), card);
    ok(page.node(id).style.outline.includes('dashed'));
    const { line, paper } = page.looks(id);
    deepEqual([line, paper], ['own', []], 'the line is seen, and no paper is left on the page');
    page.pass(200);
    deepEqual(page.inHand(id), card);
    await page.letGo(at.x, at.y);
    deepEqual(page.looks(id).paper, card);
    await page.rest();
    deepEqual(page.left(), []);
  });
}

test('the frame of a block that is taken again while it lands is as large as the block', async (t) => {
  const page = openRoom(t, 6, { page: free(KINDS['a text']) });
  await carry(page, 'b2', [[5, 0], [44, 0]]);
  escape(page);
  await sleep(40);
  page.pass(100);
  await carry(page, 'b2', [[5, 0], [30, 0]]);
  const { left, width, height } = page.editor.querySelector('[data-above] > [data-ahead]').style;
  deepEqual([left, width, height], ['150px', '480px', '80px']);
});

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

test('what still lands when another block is let go keeps its paper till it is there', async (t) => {
  const page = openRoom(t, 6);
  await carry(page, 'b1', [[0, 30], [10, 80]]);
  escape(page);
  await sleep(40);
  page.pass(100);
  await carry(page, 'b4', [[0, 30], [10, -80]]);
  escape(page);
  await sleep(40);
  deepEqual([page.looks('b1').paper, page.looks('b4').paper], [CARD, CARD]);
  await page.rest();
  deepEqual(page.left(), []);
});

/** Takes b4 a little and lets it go, `by` from where it was, so that it stays there and the page isn't drawn anew.
 * @type {Record<string, (page: any, by?: number[]) => Promise<void>>} */
const STAYS = {
  'in its own slot': async (page, by = [-10, 10]) => {
    const { x, y } = await carry(page, 'b4', [[0, 30], by]);
    await page.letGo(x, y);
  },
  'with Escape': async (page, by = [-10, 10]) => {
    await carry(page, 'b4', [[0, 30], by]);
    escape(page);
    await sleep(40);
  },
};
/** The ways that have begun and not gone on yet, of what `id` shows and of its paper. @param {any} page
 * @param {string} id */
const setsOut = (page, id) => page.running.filter((/** @type {any} */ one) => one.id === id && one.keys[0].transform
  && !one.currentTime);
/** How much is seen of the one paper of b1. @param {any} page @returns {number} */
function paperSeen(page) {
  const { paper } = page.looks('b1');
  equal(paper.length, 1, 'it has one paper');
  return paper[0].seen;
}

for (const [how, letGo] of Object.entries(STAYS)) for (const ms of [210, 290]) {
  test(`${ms} ms after a card was let go another block is let go ${how}: the card goes on fading, once`, async (t) => {
    const page = openRoom(t, 6), at = await carry(page, 'b1', [[0, 30], [60, 190]]);
    await page.letGo(at.x, at.y);
    page.pass(ms);
    const node = page.node('b1'), was = paperSeen(page);
    ok(was > 0 && was < 1, `it has landed, and its paper is going: ${was}`);
    await letGo(page);
    deepEqual([page.order(), page.node('b1') === node], ['b0,b2,b3,b1,b4,b5', true], 'the page isn’t drawn anew');
    equal(setsOut(page, 'b4').length, 2, 'the other one flies home on its paper');
    const all = [was, paperSeen(page)];
    for (const more of [5, 45, 50, 100, 100]) {
      page.pass(more);
      all.push(paperSeen(page));
    }
    ok(all.every((seen, i) => !i || seen <= all[i - 1]), `it is never brighter than it was: ${all}`);
    deepEqual([all[1], all.at(-1)], [was, 0], 'it goes on from where it was, and then it is gone');
    await page.rest();
    deepEqual(page.left(), []);
  });
}

for (const [how, letGo] of Object.entries(STAYS)) {
  for (const [what, by, ways] of /** @type {const} */ ([['whose words are on their way', [60, 190], 2],
    ['that is at its place while others pass', [0, 80], 0]])) {
    test(`100 ms after a card was let go, one ${what}, another block is let go ${how}: it keeps its paper`,
      async (t) => {
        const page = openRoom(t, 6), at = await carry(page, 'b1', [[0, 30], [...by]]);
        await page.letGo(at.x, at.y);
        page.pass(100);
        await letGo(page);
        equal(setsOut(page, 'b1').length, ways);
        ok(setsOut(page, 'b2').length, 'one that it passed is still on its way');
        const all = [paperSeen(page)];
        for (const more of [199, 51]) {
          page.pass(more);
          all.push(paperSeen(page));
        }
        deepEqual(all, [1, 1, 0.5], 'whole till all are there, and then it goes');
        await page.rest();
        deepEqual(page.left(), []);
      });
  }
}

/** b1 is let go in a new place, and so much time goes. @param {any} page @param {number} ms
 * @returns {Promise<number>} how far its words are from their place then, in px */
async function landFor(page, ms) {
  const at = await carry(page, 'b1', [[0, 30], [60, 190]]);
  await page.letGo(at.x, at.y);
  page.pass(ms);
  const [words, own] = [page.node('b1').firstElementChild, page.node('b1')].map((each) => each.getBoundingClientRect());
  return Math.hypot(words.left - own.left, words.top - own.top - AIR);
}
/** How much is seen of the paper of b1 now, and after each of `steps`, in ms. @param {any} page
 * @param {number[]} steps */
const seenOver = (page, steps) => [paperSeen(page), ...steps.map((ms) => {
  page.pass(ms);
  return paperSeen(page);
})];

// What is let go stands right where it was, so nothing is on its way. A pulled size ends like that too
// (../src/canvas/size-in-hand.js).
for (const [how, letGo] of Object.entries({ ...STAYS, 'after its size was pulled': async (/** @type {any} */ page) =>
  slide(page.canvas, seen(page.canvas), new Set()) })) for (const ms of [198, 200]) {
  test(`${ms} ms after a card was let go, with under 1 px left, another block is let go ${how}, where it stood: the `
    + 'card fades from full, once', async (t) => {
    const page = openRoom(t, 6), far = await landFor(page, ms), node = page.node('b1');
    ok(far < 1, `it is all but there: ${far}`);
    equal(paperSeen(page), 1, 'and its paper has not begun to go');
    await letGo(page, [0, 0]);
    deepEqual([page.order(), page.node('b1') === node], ['b0,b2,b3,b1,b4,b5', true], 'the page isn’t drawn anew');
    const begun = page.running.filter((/** @type {any} */ one) => !one.currentTime);
    deepEqual([[...new Set(begun.map((/** @type {any} */ one) => one.id))],
      begun.filter((/** @type {any} */ one) => one.keys[0].transform)], [['b1'], []], 'nothing moves');
    deepEqual(page.looks('b4').paper, [], 'the other one has no paper');
    deepEqual(seenOver(page, [50, 25, 25, 100]), [1, 0.5, 0.25, 0, 0]);
    await page.rest();
    deepEqual([page.looks('b1').paper, page.left()], [[], []]);
  });
}

for (const [how, letGo] of Object.entries(STAYS)) {
  test(`with more than 1 px left, another block is let go ${how}, where it stood: the card goes on to its place first`,
    async (t) => {
      const page = openRoom(t, 6), far = await landFor(page, 196);
      ok(far > 1 && far < 2, `it is not quite there: ${far}`);
      await letGo(page, [0, 0]);
      equal(setsOut(page, 'b1').length, 2, 'its words are on their way, on their paper');
      deepEqual(seenOver(page, [100, 100, 50, 50]), [1, 1, 1, 0.5, 0]);
      await page.rest();
      deepEqual(page.left(), []);
    });
}

test('the paper of a card that has landed goes along when the page puts its words elsewhere', async (t) => {
  const page = openRoom(t, 6), at = await carry(page, 'b1', [[0, 30], [60, 190]]);
  await page.letGo(at.x, at.y);
  page.pass(290);
  await carry(page, 'b4', [[0, 30], [-10, 10]]);
  escape(page);
  page.grow(0, 30);
  await sleep(40);
  deepEqual(setsOut(page, 'b1').map((/** @type {any} */ { keys }) => keys[0].transform),
    ['translate(0px, -30px)', 'translate(0px, -30px)'], 'the words, and the paper under them');
  equal(paperSeen(page), 0.1);
  await page.rest();
  deepEqual(page.left(), []);
});

// The page is drawn anew by the second drop, and what still lands goes on without paper, as it did before the card.
test('two blocks are let go in new places, one while the other lands: all words are there, and go on', async (t) => {
  const page = openRoom(t, 6), own = new Map(page.words()), first = await carry(page, 'b1', [[0, 30], [60, 190]]);
  await page.letGo(first.x, first.y);
  page.pass(100);
  const node = page.node('b1'), was = node.firstElementChild.getBoundingClientRect();
  const { x, y } = await carry(page, 'b4', [[0, 30], [-10, 90]]);
  await page.letGo(x, y);
  equal(page.order(), 'b0,b2,b3,b1,b5,b4');
  const words = page.node('b1').firstElementChild, now = words.getBoundingClientRect();
  ok(page.node('b1') !== node, 'the page is drawn anew');
  deepEqual([was.left - now.left, was.top - now.top], [30, 15], 'the first one was half way');
  deepEqual(setsOut(page, 'b1').filter((/** @type {any} */ one) => one.node === words)
    .map((/** @type {any} */ { keys }) => keys[0].transform), ['translate(30px, 15px)'], 'and goes on from there');
  await page.rest();
  deepEqual(page.words(), page.order().split(',').map((/** @type {string} */ id) => [id, own.get(id)]));
  deepEqual(page.left(), []);
});
