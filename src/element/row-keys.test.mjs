// On an article no keys, in any order, lay a block over another, but for one that grows where it stands.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { lying, open, uneven } from './rows-harness.mjs';

test('several blocks with Shift held only move, so they are not laid over others either', () => {
  for (const frame of ['wide', 'compact']) for (const altKey of [false, true]) {
    for (const [ids, key] of /** @type {[string[], string][]} */ ([[['quote', 'button'], 'ArrowUp'],
      [['c0p', 'c0h'], 'ArrowDown'], [['c0p', 'c0h'], 'ArrowUp']])) {
      const page = open(columnsPage(2), frame), what = `${frame} ${ids} ${altKey ? 'Alt+' : ''}Shift+${key}`;
      page.alt(ids, 'Shift', 0);
      page.press(key, true, altKey);
      page.release();
      deepEqual(page.el.section, page.before, what);
      ok(page.note().startsWith('That would cover '), `${what}: ${page.note()}`);
    }
  }
});

test('a lifted block that both moves and changes size is a move', () => {
  for (const frame of ['wide', 'compact']) for (const size of ['ArrowLeft', 'ArrowDown']) {
    const page = open(columnsPage(2), frame);
    page.alt(['quote'], 'Shift', 0);
    page.press(' ');
    page.press('ArrowUp');
    page.press(size, true);
    page.press(' ');
    deepEqual(page.el.section, page.before, `${frame} ${size}`);
    ok(/put back\. That would cover /.test(page.note()), page.note());
  }
});

/** How many pairs lie on each other in `now` that did not in `was`. Each has a block that grew where it stands.
 * @param {any} was @param {any} now @param {boolean} shifted a key that changes size was pressed
 * @param {string} what */
function larger(was, now, shifted, what) {
  let pairs = 0;
  for (const frame of ['wide', 'compact']) {
    const before = was.layout.frames[frame].places, after = now.layout.frames[frame].places;
    const had = overlaps(was, frame).map((pair) => pair.split(' on ').sort().join());
    for (const pair of overlaps(now, frame).map((on) => on.split(' on ').sort())) {
      if (had.includes(pair.join())) continue;
      ok(shifted && pair.some((id) => {
        const [r0, c0, r1, c1] = before[id].area, [t, l, b, r] = after[id].area;
        return l === c0 && (b - t > r1 - r0 || r - l > c1 - c0);
      }), `${pair} in ${frame}, ${what}`);
      pairs++;
    }
  }
  return pairs;
}

test('1200 keys in any order: a new overlap comes only from a block that grew where it stands', () => {
  let seed = 5, moved = 0, grown = 0;
  const some = (/** @type {number} */ n) => (seed = (seed * 48271) % 2147483647) % n;
  const arrows = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  for (const make of [() => columnsPage(2), () => columnsPage(3), () => columnsPage(4), uneven, lying]) {
    for (const frame of ['wide', 'compact']) for (let round = 0; round < 6; round++) {
      const page = open(make(), frame), names = page.before.blocks.map(({ id }) => id), typed = [];
      let seen = 1, shifted = false;
      page.alt([names[some(names.length)]], 'Shift', 0);
      for (let i = 0; i < 20; i++) {
        if (!some(5)) {
          const chosen = [0, 1, 2].slice(some(3)).map(() => names[some(names.length)]);
          page.alt([...new Set(chosen)], 'Shift', 0);
          typed.push(`[${chosen}]`);
        }
        const key = some(6) ? arrows[some(4)] : [' ', ' ', 'Escape'][some(3)];
        const shift = arrows.includes(key) && !some(3), alt = arrows.includes(key) && some(3) > 0;
        page.press(key, shift, alt);
        if (some(2)) page.release();
        typed.push(`${alt ? 'Alt+' : ''}${shift ? 'Shift+' : ''}${key}`);
        shifted ||= shift;
        // One key can end a move that was under way, and then do its own: two pages stored.
        const fresh = page.stored.slice(seen);
        seen += fresh.length;
        for (const [k, now] of fresh.entries()) {
          const was = page.stored[seen - fresh.length + k - 1];
          grown += larger(was, now, shifted, `${make.name} ${frame}: ${typed.join(' ')}`);
        }
        moved += fresh.length;
        if (fresh.length) shifted = shift;
      }
    }
  }
  ok(moved > 200 && grown > 0, `${moved} moves, ${grown} grew over another`);
});
