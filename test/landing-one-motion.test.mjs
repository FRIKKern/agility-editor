// What is let go and what makes room for it arrive together, in one movement of 200 ms. The paper under carried words
// is opaque all the way, and gone in the frame where everything lies still. The clock is stopped on the way: at the end
// alone a paper that fades, or a card that comes later than the others, isn't seen.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { holdBlocks } from '../src/canvas/held-blocks.js';
import { ease, look } from '../test-support/flight-clock.mjs';
import { article, quiet, sleep, view } from '../test-support/held-article.mjs';
import { asOne, carry, drop, halfway, left, LONG, near, PAST, PAST_TWO, pull, rest, start, still, STOPS }
  from '../test-support/landing-stops.mjs';

test('the curve here is the browser’s', () => {
  // Read from the curve itself: at x = 0.5 of cubic-bezier(.25, .1, .25, 1) y is 0.8024.
  near([ease(0), ease(0.5), ease(1)], [0, 0.8024, 1], 'ease');
  ok(STOPS.every((ms, i) => !i || left(ms) < left(STOPS[i - 1])), 'and it never stands still');
});

test('a card and the blocks that make room for it arrive in the same frame, and the paper goes in it', async (t) => {
  const { page, clock } = start(t);
  page.editor.select(['b1']);
  await drop(page, 'b1', 0, PAST);
  equal(page.order(), 'b0,b2,b3,b1,b4,b5');
  asOne(page, clock, PAST_TWO, ['b1']);
});

test('several blocks at once have a paper each', async (t) => {
  const { page, clock } = start(t);
  page.editor.select(['b1', 'b3']);
  await drop(page, 'b1', 0, 45);
  equal(page.order(), 'b0,b2,b1,b3,b4,b5');
  asOne(page, clock, { b1: [0, -35], b2: [0, 80], b3: [0, 45] }, ['b1', 'b3']);
});

test('a picture has no paper, as before, and arrives with the others', async (t) => {
  const { page, clock } = start(t);
  page.editor.select(['b2']);
  await drop(page, 'b2', 0, 50);
  equal(page.order(), 'b0,b1,b3,b2,b4,b5');
  asOne(page, clock, { b2: [0, -30], b3: [0, 80] }, []);
});

test('a copy comes from the hand on paper, and the one it was made of stays where it is', async (t) => {
  const { page, clock } = start(t, 4), node = page.node('b1');
  const hold = holdBlocks(page.canvas, [node], true);
  hold.follow(0, 100, false);
  hold.letGo(() => {
    const copy = node.cloneNode(true);
    copy.dataset.blockId = 'b9';
    node.after(copy);
  });
  await sleep(40);
  asOne(page, clock, { b9: [0, 20], b2: [0, -80], b3: [0, -80] }, ['b9']);
});

/** Without `article`, so a block can go anywhere, and here b3 lies on the place of b1. */
function free() {
  const section = article(4), { article: _, ...layout } = section.layout;
  /** @type {any} */ (layout.frames.wide.places).b3.area = [2, 5, 3, 21];
  return { ...section, layout };
}
/** @typedef {ReturnType<typeof import('../test-support/held-article.mjs').open>} Page */
/** @type {Record<string, (page: Page, x: number, y: number) => unknown>} */
const HOME = {
  Escape: (page) => page.node('b1').dispatchEvent(new view.KeyboardEvent('keydown',
    { key: 'Escape', bubbles: true, cancelable: true })),
  'another button': (page, x, y) => page.move(x, y, { buttons: 3 }),
};
for (const [how, end] of Object.entries(HOME)) for (const section of [undefined, free]) {
  test(`${how} ${section ? 'on a page where texts lie on each other' : 'in an article'}: it flies home on its paper`,
    async (t) => {
      const { page, clock } = start(t, 4, section && { page: section() }), was = [page.order(), page.places()];
      page.editor.select(['b1']);
      const [x, y] = await carry(page, 'b1', 10, PAST);
      await end(page, x, y);
      await sleep(60);
      asOne(page, clock, { b1: [10, PAST] }, ['b1']);
      await page.letGo(x, y);
      deepEqual([page.order(), page.places()], was, 'nothing is stored');
      still(page, clock);
    });
}

for (const yes of [true, false]) {
  test(`an app takes its time and says ${yes ? 'yes' : 'no'}: all land before the answer and only a no sends them back`,
    async (t) => {
      /** @type {() => void} */ let answer = () => {};
      const { page, clock } = start(t, 6, { accept: () => new Promise((done, fail) => {
        answer = () => { if (yes) done({ rev: '2', field_revs: {} }); else fail(new Error('No room')); };
      }) });
      page.editor.select(['b1']);
      await page.letGo(...await carry(page, 'b1', 0, PAST));
      asOne(page, clock, PAST_TWO, ['b1']);
      clock.to(500);
      answer();
      await quiet();
      await sleep(60);
      asOne(page, clock, yes ? {} : { b1: [0, 160], b2: [0, -80], b3: [0, -80] }, yes ? [] : ['b1'], 500);
    });
}

test('with less motion asked for nothing flies, and there is no paper', async (t) => {
  const { page, clock } = start(t), { matchMedia } = view;
  t.after(() => { Object.assign(view, { matchMedia }); });
  Object.assign(view, { matchMedia: (/** @type {string} */ query) => ({ matches: /reduced-motion/.test(query),
    addEventListener() {}, removeEventListener() {} }) });
  page.editor.select(['b1']);
  await drop(page, 'b1', 0, PAST);
  equal(page.order(), 'b0,b2,b3,b1,b4,b5');
  still(page, clock);
});

test('another block is let go while the first lands: both arrive with the others, each on its paper', async (t) => {
  const { page, clock, on } = await halfway(t);
  page.editor.select(['b4']);
  await drop(page, 'b4', 0, 50);
  equal(page.order(), 'b0,b2,b3,b1,b5,b4');
  asOne(page, clock, { ...on, b4: [0, -30], b5: [0, 80] }, ['b1', 'b4'], 100);
});

/** The same, in an app that takes its time over what comes next. @param {any} t @param {boolean} yes its answer */
async function halfwayAndSlow(t, yes) {
  /** @type {() => void} */ let answer = () => {};
  let first = true;
  const { page, clock } = start(t, 6, { accept: () => {
    if (first) { first = false; return { rev: '2', field_revs: {} }; }
    return new Promise((done, fail) => {
      answer = () => { if (yes) done({ rev: '3', field_revs: {} }); else fail(new Error('No room')); };
    });
  } });
  page.editor.select(['b1']);
  await drop(page, 'b1', 0, PAST);
  clock.to(100);
  return { page, clock, async answers() { answer(); await quiet(); await sleep(60); } };
}

test('another page replaces a pending drop: even reused block ids start at rest without paper', async (t) => {
  const { page, clock, answers } = await halfwayAndSlow(t, true);
  page.editor.select(['b4']);
  await page.letGo(...await carry(page, 'b4', 0, 50));
  equal(page.held(), false);
  equal(look(clock, page.node('b1')).papers.length, 1);
  page.editor.section = { ...article(6), id: 's2' };
  await quiet();
  await sleep(60);
  equal(page.order(), 'b0,b1,b2,b3,b4,b5');
  still(page, clock);
  await answers();
  still(page, clock);
});

test('the words move in while a card lands: a late answer never sends it sideways', async (t) => {
  const { page, clock, answers } = await halfwayAndSlow(t, true);
  // The words, but not their block, are now set 40 px further in, also when the page is drawn again.
  const { prototype } = view.Element, { getBoundingClientRect } = prototype;
  prototype.getBoundingClientRect = /** @type {any} */ (function rect() {
    const box = getBoundingClientRect.call(this);
    if (this === page.node('b1')?.firstElementChild) box.left += 40;
    return box;
  });
  page.editor.select(['b4']);
  await page.letGo(...await carry(page, 'b4', 0, 50));
  equal(page.held(), false);
  clock.to(500);
  equal(look(clock, page.node('b1')).papers.length, 0);
  await answers();
  equal(page.order(), 'b0,b2,b3,b1,b5,b4');
  asOne(page, clock, {}, [], 500);
});

for (const yes of [true, false]) {
  test(`the first lands while an app thinks of the next, and says ${yes ? 'yes' : 'no'}: it stays where it lies`,
    async (t) => {
      const { page, clock, answers } = await halfwayAndSlow(t, yes);
      page.editor.select(['b4']);
      await page.letGo(...await carry(page, 'b4', 0, 50));
      asOne(page, clock, { ...rest(PAST_TWO, 100), b4: [0, -30], b5: [0, 80] }, ['b1', 'b4'], 100);
      clock.to(500);
      await answers();
      equal(page.order(), yes ? 'b0,b2,b3,b1,b5,b4' : 'b0,b2,b3,b1,b4,b5');
      asOne(page, clock, yes ? {} : { b4: [0, 80], b5: [0, -80] }, yes ? [] : ['b4'], 500);
    });
}

test('the first lands while an app thinks of another block’s width: it stays where it lies, without paper',
  async (t) => {
    const { page, clock, answers } = await halfwayAndSlow(t, true);
    await (await pull(page, 'b4'))();
    clock.to(500);
    still(page, clock);
    await answers();
      asOne(page, clock, {}, [], 500);
  });

test('the page scrolls while the first lands, and an app thinks of the next: the first stays where it lies',
  async (t) => {
    const { page, clock, answers } = await halfwayAndSlow(t, true);
    page.editor.select(['b4']);
    const at = await carry(page, 'b4', 0, 50);
    await page.scroll(60);
    await page.letGo(...at);
    asOne(page, clock, { ...rest(PAST_TWO, 100), b4: [0, 30], b5: [0, 80] }, ['b1', 'b4'], 100);
    clock.to(500);
    await answers();
    equal(page.order(), 'b0,b2,b3,b1,b5,b4');
    asOne(page, clock, {}, [], 500);
  });

test('something else breaks off the flight of a card: it is at its place, and its paper is gone', async (t) => {
  const { page, clock } = await halfway(t);
  clock.breakOff(page.node('b1').firstElementChild);
  clock.to(116);
  const { offset, clear, handles, papers } = look(clock, page.node('b1'));
  deepEqual([offset, clear, handles.every((each) => each === 1), papers], [[0, 0], false, true, []]);
  clock.to(LONG);
  still(page, clock);
});

test('another block is sent home while the first lands: the first goes on from where it was, on its paper',
  async (t) => {
    const { page, clock, on } = await halfway(t);
    page.editor.select(['b4']);
    const [x, y] = await carry(page, 'b4', 0, 50);
    await page.move(x, y, { buttons: 3 });
    asOne(page, clock, { ...on, b4: [0, 50] }, ['b1', 'b4'], 100);
  });

test('the same block is taken while it lands: there is one paper, in the hand', async (t) => {
  const { page, clock, on } = await halfway(t), at = await carry(page, 'b1', 0, 20);
  const { offset, clear, papers } = look(clock, page.node('b1'));
  deepEqual([offset, clear, papers], [[0, 0], false, []], 'nothing of the first landing is left on the page');
  const place = page.editor.querySelector('[data-held]').firstElementChild;
  equal(place.children.length, 2, 'the paper and the block');
  equal([...place.lastElementChild.children].filter((part) => part.style.zIndex === '-1').length, 0);
  await page.letGo(...at);
  asOne(page, clock, { ...on, b1: [0, 20] }, ['b1'], 100);
});

test('the same block’s width is pulled while it lands: it is at its place, without paper', async (t) => {
  const { page, clock, on } = await halfway(t), letGo = await pull(page, 'b1');
  const { offset, clear, papers } = look(clock, page.node('b1'));
  deepEqual([offset, clear, papers], [[0, 0], false, []]);
  await letGo();
  const { b1: _, ...others } = on;
  asOne(page, clock, others, [], 100);
});

test('another block’s width is let go while a card lands: the card keeps its paper until it is there', async (t) => {
  const { page, clock, on } = await halfway(t);
  await (await pull(page, 'b4'))();
  asOne(page, clock, on, ['b1'], 100);
});

test('a new size of a picture takes as long as before', async (t) => {
  const { page, clock } = start(t), letGo = await pull(page, 'b2');
  const [picture] = page.node('b2').firstElementChild.children, was = page.band('b2').top;
  // As the hand has it: half as wide and high.
  picture.getBoundingClientRect = () => ({ left: 120, top: was, width: 240, height: 40, right: 360, bottom: was + 40 });
  await letGo();
  deepEqual(clock.lasts(page.node('b2').firstElementChild.children[0]), [250]);
  clock.to(250);
  equal(clock.flying(), 0);
});

test('the page is drawn anew in the middle of a landing: all is at its place', async (t) => {
  const { page, clock } = await halfway(t);
  page.editor.values = { a: 1 };
  still(page, clock);
  clock.to(400);
  still(page, clock);
});
