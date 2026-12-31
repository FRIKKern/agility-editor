import { deepEqual, equal, ok } from 'node:assert/strict';
import { ease, look, startClock } from './flight-clock.mjs';
import { open, sleep } from './held-article.mjs';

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
  for (const { id } of page.bands()) {
    const { offset, clear, papers, handles } = look(clock, page.node(id));
    if (cards.includes(id) && page.node(id).hasAttribute('data-selected')) ok(handles.every(value => value === 0));
    near(offset, [0, 0], id);
    deepEqual([clear, papers], [false, []], id);
  }
  clock.to(begin + LONG + 50);
  for (const id of cards) if (page.node(id).hasAttribute('data-selected')) {
    ok(look(clock, page.node(id)).handles.every(value => value > 0 && value < 1));
  }
  clock.to(begin + LONG + 100);
  still(page, clock);
}

/** b1 is carried past b2, a picture, and b3. */
const PAST = 130, PAST_TWO = /** @type {Moves} */ ({ b1: [0, -30], b2: [0, 80], b3: [0, 80] });
/** What is left of `moves` after `ms`. @param {Moves} moves @param {number} ms @returns {Moves} */
const rest = (moves, ms) => Object.fromEntries(Object.entries(moves).map(([id, [x, y]]) =>
  [id, /** @type {[number, number]} */ ([x * left(ms), y * left(ms)])]));

/** b1 is let go past b2 and b3, and all are halfway in time. @param {any} t */
async function halfway(t) {
  const me = start(t), { page, clock } = me;
  page.editor.select(['b1']);
  await drop(page, 'b1', 0, PAST);
  clock.to(100);
  return { ...me, on: rest(PAST_TWO, 100) };
}

/** Pulls the right side of a block 150 px in. @param {Page} page @param {string} id */
async function pull(page, id) {
  const y = page.band(id).top + 40;
  page.editor.select([id]);
  await page.hand.down(page.node(id).querySelector('[data-resize=e]'), { x: 600, y });
  await page.move(450, y);
  equal(page.node(id).style.width, '330px', 'its size follows the hand');
  return () => page.letGo(450, y);
}

export { asOne, carry, drop, halfway, left, LONG, near, PAST, PAST_TWO, pull, rest, start, still, STOPS };
