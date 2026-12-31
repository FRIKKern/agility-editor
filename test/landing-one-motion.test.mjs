// What is let go and what makes room for it arrive together, in one movement of 200 ms. The paper under carried words
// is opaque all the way, and gone in the frame where everything lies still. The clock is stopped on the way: at the end
// alone a paper that fades, or a card that comes later than the others, isn't seen.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { holdBlocks } from '../src/canvas/held-blocks.js';
import { ease, look, startClock } from '../test-support/flight-clock.mjs';
import { article, open, quiet, sleep, view } from '../test-support/held-article.mjs';
import { WAYS } from '../test-support/held-saves.mjs';

const LONG = 200, STOPS = [0, 50, 100, 150, 199];
/** How much of the way is left after `ms`. @param {number} ms */
const left = (ms) => 1 - ease(ms / LONG);
/** @typedef {ReturnType<typeof open>} Page */
/** @typedef {Record<string, [number, number]>} Moves how many px beside its place each begins */

/** @param {any} t @param {number} [count] @param {object} [how] */
function start(t, count = 6, how = {}) {
  const page = open(t, count, how);
  return { page, clock: startClock() };
}
/** @param {number[]} seen @param {number[]} want @param {string} said */
const near = (seen, want, said) => ok(seen.every((n, i) => Math.abs(n - want[i]) < 0.01), `${said}: ${seen}, ${want}`);

/** Takes a block 10 px from its top and carries it. @param {Page} page @param {string} id @param {number} dx
 * @param {number} dy @returns {Promise<[number, number]>} where the hand is then */
async function carry(page, id, dx, dy) {
  const y = page.band(id).top + 10;
  await page.take(id, 300, y);
  await page.move(300 + dx, y + dy);
  // On a page where a block can go anywhere it is in the hand a frame or two later.
  for (let i = 0; i < 20 && !page.held(); i++) await sleep(10);
  equal(page.held(), true);
  return [300 + dx, y + dy];
}
/** @param {Page} page @param {string} id @param {number} dx @param {number} dy */
async function drop(page, id, dx, dy) {
  await page.letGo(...await carry(page, id, dx, dy));
  equal(page.held(), false);
}

/** Everything is at its place, and nothing of the way there is left. @param {Page} page @param {any} clock */
function still(page, clock) {
  equal(page.held(), false);
  for (const { id } of page.bands()) {
    const { offset, clear, handles, papers } = look(clock, page.node(id));
    near(offset, [0, 0], `${id} is at its place`);
    deepEqual([clear, papers.length, handles.every((each) => each === 1)], [false, 0, true], `${id} at rest`);
  }
  equal(clock.flying(), 0);
}

/** From `begin` on, those in `moves` and no others go to their places as one. Those in `cards` have paper.
 * @param {Page} page @param {any} clock @param {Moves} moves @param {string[]} cards @param {number} [begin] */
function asOne(page, clock, moves, cards, begin = 0) {
  for (const ms of STOPS) {
    clock.to(begin + ms);
    for (const { id } of page.bands()) {
      const { offset, clear, handles, papers } = look(clock, page.node(id)), said = `${id} after ${ms} ms`;
      const [x, y] = moves[id] ?? [0, 0];
      near(offset, [x * left(ms), y * left(ms)], said);
      equal(clear, id in moves, said);
      equal(papers.length, Number(cards.includes(id)), `${said}: papers`);
      for (const paper of papers) {
        near(paper.offset, offset, `${said}: the paper is under the words`);
        equal(paper.opacity, 1, `${said}: and opaque`);
        near([paper.shadow], [left(ms)], `${said}: its shadow goes on the way`);
        ok(handles.every((each) => each === 0), `${said}: no handles yet`);
      }
    }
  }
  clock.to(begin + LONG);
  still(page, clock);
}

/** b1 is carried past b2, a picture, and b3. */
const PAST = 130, PAST_TWO = /** @type {Moves} */ ({ b1: [0, -30], b2: [0, 80], b3: [0, 80] });
/** What is left of `moves` after `ms`. @param {Moves} moves @param {number} ms @returns {Moves} */
const rest = (moves, ms) => Object.fromEntries(Object.entries(moves).map(([id, [x, y]]) =>
  [id, /** @type {[number, number]} */ ([x * left(ms), y * left(ms)])]));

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
  test(`an app takes its time and says ${yes ? 'yes' : 'no'}: nothing flies until then, and then all as one`,
    async (t) => {
      /** @type {() => void} */ let answer = () => {};
      const { page, clock } = start(t, 6, { accept: () => new Promise((done, fail) => {
        answer = () => { if (yes) done({ rev: '2', field_revs: {} }); else fail(new Error('No room')); };
      }) });
      page.editor.select(['b1']);
      await page.letGo(...await carry(page, 'b1', 0, PAST));
      clock.to(500);
      deepEqual([page.held(), clock.flying()], [true, 0], 'it stays where it was let go');
      answer();
      await quiet();
      await sleep(60);
      asOne(page, clock, yes ? PAST_TWO : { b1: [0, PAST] }, ['b1'], 500);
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

/** b1 is let go past b2 and b3, and all are halfway in time. @param {any} t */
async function halfway(t) {
  const me = start(t), { page, clock } = me;
  page.editor.select(['b1']);
  await drop(page, 'b1', 0, PAST);
  clock.to(100);
  return { ...me, on: rest(PAST_TWO, 100) };
}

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
  equal(page.held(), true);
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
  equal(page.held(), true);
  clock.to(500);
  equal(look(clock, page.node('b1')).papers.length, 0);
  await answers();
  equal(page.order(), 'b0,b2,b3,b1,b5,b4');
  asOne(page, clock, { b4: [0, -30], b5: [0, 80] }, ['b4'], 500);
});

for (const yes of [true, false]) {
  test(`the first lands while an app thinks of the next, and says ${yes ? 'yes' : 'no'}: it stays where it lies`,
    async (t) => {
      const { page, clock, answers } = await halfwayAndSlow(t, yes);
      page.editor.select(['b4']);
      await page.letGo(...await carry(page, 'b4', 0, 50));
      clock.to(500);
      await answers();
      equal(page.order(), yes ? 'b0,b2,b3,b1,b5,b4' : 'b0,b2,b3,b1,b4,b5');
      asOne(page, clock, yes ? { b4: [0, -30], b5: [0, 80] } : { b4: [0, 50] }, ['b4'], 500);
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
    clock.to(500);
    await answers();
    equal(page.order(), 'b0,b2,b3,b1,b5,b4');
    asOne(page, clock, { b4: [0, 30], b5: [0, 80] }, ['b4'], 500);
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

/** Pulls the right side of a block 150 px in. @param {Page} page @param {string} id */
async function pull(page, id) {
  const y = page.band(id).top + 40;
  page.editor.select([id]);
  await page.hand.down(page.node(id).querySelector('[data-resize=e]'), { x: 600, y });
  await page.move(450, y);
  equal(page.node(id).style.width, '330px', 'its size follows the hand');
  return () => page.letGo(450, y);
}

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

/** The least there can be of a page with places: each block 80 px high, under the one before. @param {any} canvas */
function stand(canvas) {
  const { prototype } = view.Element, { getBoundingClientRect } = prototype;
  prototype.getBoundingClientRect = /** @type {any} */ (function rect() {
    const own = this.closest('[data-block-id]'), layer = this.closest('[data-held]');
    const box = (/** @type {number} */ top, high = 80) => ({ left: 100, top, width: 480, height: high, right: 580,
      bottom: top + high });
    if (layer) {
      const down = Number(/, ([-\d.]+)px\)/.exec(layer.style.transform)?.[1] ?? 0);
      return box(down + (own ? parseFloat(own.parentElement.style.top) : 0));
    }
    if (own && canvas.contains(own)) {
      return box(80 * [...canvas.querySelectorAll('[data-block-id]')].indexOf(own));
    }
    return box(0, 0);
  });
  return () => { prototype.getBoundingClientRect = getBoundingClientRect; };
}

const MOMENTS = /** @type {const} */ ({ 'before it lands': -1, 'on the way': 100, 'when it has landed': 250 });
for (const [way, mount] of Object.entries(WAYS)) for (const [when, at] of Object.entries(MOMENTS)) {
  for (const [answer, how] of /** @type {const} */ ([['yes', ''], ['no', '500']])) for (const own of [true, false]) {
    const what = own ? 'the block that is written in' : 'another block';
    test(`${way}: ${what} lands, and the save is answered ${answer} ${when}: the caret and the words stand`,
      async (t) => {
        const page = await mount(t), { editor, box, caret } = page;
        await page.open('h1');
        await page.key('Enter');
        await page.type('One');
        await page.key('Enter');
        await page.type('Two');
        equal(page.waiting(), 1, 'a save is on its way');
        const canvas = editor.querySelector('[data-slot=agility-canvas]'), text = box();
        const node = () => own ? text.closest('[data-block-id]') : canvas.querySelector('[data-block-id=h1]');
        const back = stand(canvas), clock = startClock(), { scrollBy } = view;
        /** @type {unknown[]} */ const scrolls = [];
        t.after(() => { clock.stop(); back(); Object.assign(view, { scrollBy }); });
        Object.assign(view, { scrollBy: (/** @type {unknown} */ by) => { scrolls.push(by); } });
        let words = 'Two';
        const stands = (/** @type {string} */ said) => {
          deepEqual(caret().slice(1), [words, words.length, words.length], said);
          ok(box() === text && text.isConnected, `${said}: the same text`);
        };
        const answers = async () => {
          page.fail(how);
          await page.answer();
          // Whatever it was, a page may be drawn anew after it.
          editor.refreshValues();
          await quiet();
          stands('answered');
        };
        const hold = holdBlocks(canvas, [node()], false);
        hold.follow(0, 40, false);
        if (at < 0) await answers();
        hold.letGo();
        await sleep(40);
        let flies = true;
        for (const ms of [0, 50, 100, 150, 199, 200, 250]) {
          clock.to(ms);
          if (ms === at) { await answers(); flies = false; }
          if (ms === 50) { await page.type('!'); words += '!'; }
          const { offset, clear, papers } = look(clock, node()), on = flies && ms < LONG;
          stands(`${ms} ms`);
          near(offset, [0, on ? 40 * left(ms) : 0], `${ms} ms`);
          deepEqual([clear, papers.length], [on, Number(on)], `${ms} ms: never clear without its paper`);
          for (const paper of papers) {
            near([...paper.offset, paper.opacity], [...offset, 1], `${ms} ms: the paper`);
          }
        }
        deepEqual([clock.flying(), scrolls], [0, []], 'at rest, and the page has not scrolled');
        await page.type('?');
        words += '?';
        stands('and the author writes on');
      });
  }
}
