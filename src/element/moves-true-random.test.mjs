// Moves in random orders, by keys, drags and lifts, on the wide page and the phone: each is what its note says.
// SEEDS=<count> runs more of them, SEED=<n> one alone.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { drawnOrder } from '../canvas/article-order.js';
import { open } from './rows-harness.mjs';

const readsAs = (/** @type {any} */ page) => page.blocks.map((/** @type {any} */ { id }) => id).join(' ');
const drawn = (/** @type {any} */ page, /** @type {string} */ frame) => drawnOrder(page, frame).split('\0').join(' ');

/** Numbers from 0 to 1, the same for the same seed. @param {number} seed */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** @type {Record<string, (page: any) => void>} */
const KINDS = {
  plain() {}, derived({ layout }) { delete layout.frames.compact.places; delete layout.frames.compact.pin; },
  none({ layout }) { delete layout.frames.compact; }, separate({ layout }) { layout.compactOrder = 'separate'; },
  partial({ layout }) { for (const id of ['quote', 'button']) delete layout.frames.compact.places[id]; },
  gaps({ layout }) { for (const id of ['quote', 'button']) {
    const [a, b, c, d] = layout.frames.wide.places[id].area;
    layout.frames.wide.places[id].area = [a + 2, b, c + 2, d];
  } },
  free({ layout }) { delete layout.article; },
};

test('in random orders a move is what it says, a step changes the page, and Undo and Redo are exact', () => {
  const one = process.env.SEED, count = Number(process.env.SEEDS ?? 25), sum = { steps: 0, still: 0, follows: 0 };
  for (let seed = one ? Number(one) : 1; seed <= (one ? Number(one) : count); seed += 1) for (const kind in KINDS) {
    const next = random(seed), pick = (/** @type {any[]} */ list) => list[Math.floor(next() * list.length)];
    const page = columnsPage(1 + Math.floor(next() * 4), pick(['columns', 'rows']));
    KINDS[kind](page);
    let frame = pick(['wide', 'wide', 'compact']);
    const { el, stored, drag, alt, press, note } = open(page, frame);
    const words = new Map(page.blocks.map((/** @type {any} */ b) => [b.id, b]));
    /** @type {any[]} */ const did = [];
    for (let i = 0; i < 6; i += 1) {
      if (next() < 0.2) el.setAttribute('frame', frame = frame === 'wide' ? 'compact' : 'wide');
      const before = el.section, was = stored.length, ids = before.blocks.map(({ id }) => id);
      const from = Math.floor(next() * ids.length);
      const chosen = next() < 0.7 ? [ids[from]]
        : next() < 0.5 ? ids.slice(from, from + 2) : [...new Set([ids[from], pick(ids)])];
      const how = pick(['alt', 'drag', 'drag', 'lift']);
      if (how === 'alt') {
        const key = pick(['ArrowUp', 'ArrowDown', 'ArrowLeft']);
        did.push([frame, how, chosen, key]);
        alt(chosen, key);
      } else if (how === 'drag') {
        const [x, y] = [pick([0, 0, 0, 80, -120]), (Math.floor(next() * 25) - 12) * 20];
        did.push([frame, how, chosen, x, y]);
        drag(chosen, x, y);
      } else {
        const keys = Array.from({ length: 1 + Math.floor(next() * 3) }, () => pick(['ArrowUp', 'ArrowDown']));
        did.push([frame, how, chosen, ...keys]);
        el.focusBlock(chosen[0]);
        el.select(chosen);
        for (const key of [' ', ...keys, ' ']) press(key);
      }
      const after = el.section, at = `SEED=${seed} ${kind}: ${JSON.stringify(did)}\n${note()}`;
      const same = JSON.stringify(after.layout) === JSON.stringify(before.layout) && readsAs(after) === readsAs(before);
      equal(stored.length - was, same ? 0 : 1, `a step is a change, and one: ${at}`);
      deepEqual(new Map(after.blocks.map((b) => [b.id, b])), words, at);
      if (same) { sum.still += 1; continue; }
      sum.steps += 1;
      const other = frame === 'wide' ? 'compact' : 'wide', name = frame === 'wide' ? 'phone' : 'wide';
      const turned = drawnOrder(before, other) !== drawnOrder(after, other);
      if (note().includes(`The ${name} page follows.`)) { sum.follows += 1; ok(turned, `it follows: ${at}`); }
      if (note().includes(`The ${name} page stays`)) ok(!turned, `it stays: ${at}`);
      const block = / Block (\d+) of/.exec(note())?.[1];
      if (block && chosen.length === 1) {
        equal(drawnOrder(after, frame).split('\0')[Number(block) - 1], chosen[0], `where it says: ${at}`);
      }
      if (kind !== 'free') {
        const lay = new Set(overlaps(before, frame));
        deepEqual(overlaps(after, frame).filter((pair) => !lay.has(pair)), [], `nothing new is covered: ${at}`);
        // A phone page that shows the reading order, on a page that follows, goes on doing so.
        if (kind !== 'partial' && how !== 'lift' && frame === 'wide' && before.layout.compactOrder === 'article'
          && drawn(before, 'compact') === readsAs(before)) {
          equal(drawn(after, 'compact'), readsAs(after), `the phone goes along: ${at}`);
        }
      }
      ok(el.undo(), at);
      deepEqual(el.section, before, `Undo: ${at}`);
      ok(el.redo(), at);
      deepEqual(el.section, after, `Redo: ${at}`);
    }
  }
  // Else it proves nothing.
  if (!one) ok(sum.steps > count * 8 && sum.still > count && sum.follows > count, JSON.stringify(sum));
});
