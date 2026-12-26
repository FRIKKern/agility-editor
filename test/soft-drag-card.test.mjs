// The card that carried words lie on, in the hand and as they land: never two, and nothing shows the block's frame or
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

for (const [id, what, card] of /** @type {const} */ ([['b1', 'a text', CARD], ['b2', 'a picture', []]])) {
  test(`${what} that is taken again while it lands has no paper left, and leaves its place open`, async (t) => {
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
    const { top, high } = page.band(id);
    deepEqual(page.place(), { top, bottom: top + high });
    deepEqual(page.looks(id).paper, [], 'no paper is left on the page');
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

test('taken again while all are on their way home, the others stand and pass as after a rest', async (t) => {
  /** What is seen as b1 is carried past b2. @type {any[]} */ const seen = [];
  for (const again of [false, true]) {
    const own = /** @type {any} */ (article(6));
    own.blocks[2] = { id: 'b2', ...KINDS['a text'] };
    const page = openRoom(t, 6, { page: own }), { top } = page.band('b1');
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
