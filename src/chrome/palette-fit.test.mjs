// How high "+ Block" opens: the last row in sight is cut through its middle when there is more below, in any window, at
// any text size and with any number of blocks. And how far it scrolls to a row that is chosen.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keepFit, openHeight, reveal, scrollTo } from './palette-fit.js';

/** Rows in groups under headings, as they are drawn. @param {number[]} groups how many rows each has */
function drawn(groups, { head = 56, heading = 30, row = 36, scale = 1 } = {}) {
  let y = head * scale;
  /** @type {{ top: number, bottom: number }[]} */ const rows = [], headings = /** @type {typeof rows} */ ([]);
  for (const count of groups) {
    headings.push({ top: y, bottom: y += heading * scale });
    for (let i = 0; i < count; i++) rows.push({ top: y, bottom: y += row * scale });
    y += 4 * scale;
  }
  return { rows, headings, all: y };
}

test('with more below, the last row in sight is half shown and no heading ends the view', () => {
  let seen = 0;
  for (const groups of [[5, 2, 6], [6, 2, 6], [5, 2, 7], [1, 1, 1, 1, 9], [30], [2, 14]]) {
    for (const row of [36, 44, 52]) for (const scale of [1, 1.25, 2]) {
      const { rows, headings, all } = drawn(groups, { row, scale });
      const least = (rows[0].top + rows[0].bottom) / 2;
      for (let room = Math.ceil(least); room < Math.min(all, 900); room += 7) {
        const height = openHeight(rows, all, room), last = rows.filter(({ top }) => top < height).at(-1);
        ok(height <= room, 'it never runs out of its room');
        equal(height, (last.top + last.bottom) / 2, `half a row at ${room} px, rows of ${row} at ${scale}`);
        ok(headings.every(({ top }) => top >= height || top < last.top), 'a heading in sight has a row under it');
        seen++;
      }
    }
  }
  ok(seen > 1000);
});

test('it is as high as the room lets it be, and all of it when it all fits', () => {
  const { rows, all } = drawn([5, 2, 6]);
  equal(openHeight(rows, all, all), all);
  equal(openHeight(rows, all, 2000), all);
  const height = openHeight(rows, all, 400);
  ok(height > 400 - 36 - 34, 'at most a row and a heading are given up');
  equal(openHeight([], 90, 60), 60);
  equal(openHeight(rows, all, 20), 20, 'a window lower than the first row');
});

test('a chosen row is scrolled whole into sight, clear of the search field, and no further', () => {
  const view = { top: 100, height: 300, head: 56 };
  equal(scrollTo({ top: 200, bottom: 236 }, view), 100, 'it is in sight');
  equal(scrollTo({ top: 380, bottom: 416 }, view), 116, 'half under the edge');
  equal(scrollTo({ top: 140, bottom: 176 }, view), 84, 'half under the search field');
  equal(scrollTo({ top: 30, bottom: 66 }, view), 0);
  const box = /** @type {any} */ ({ clientHeight: 300, scrollTop: 100 });
  const head = /** @type {any} */ ({ offsetHeight: 56 });
  const row = /** @type {any} */ ({ offsetTop: 140, offsetHeight: 36 });
  reveal(box, head, row, /** @type {any} */ ({ offsetTop: 110 }));
  equal(box.scrollTop, 54, 'the first row of a group brings its heading');
});

test('the menu is measured as it is drawn, again when its rows change, and as the window does', () => {
  const { rows, all } = drawn([5, 2, 6]);
  /** @type {Record<string, () => void>} */ const on = {};
  const win = {
    ResizeObserver: class { constructor(/** @type {() => void} */ run) { on.drawn = run; } observe() {} },
    MutationObserver: class { constructor(/** @type {() => void} */ run) { on.placed = run; } observe() {} },
    addEventListener: (/** @type {string} */ type, /** @type {() => void} */ run) => { on[type] = run; },
    requestAnimationFrame: (/** @type {() => void} */ run) => run() };
  let room = 416, shown = rows, high = 0, given = '';
  const style = Object.defineProperty({}, 'getPropertyValue', { value: () => given });
  const box = /** @type {any} */ ({ ownerDocument: { defaultView: win }, style, scrollTop: 40,
    get clientHeight() { return Math.min(room - 2, panel.offsetHeight); },
    get offsetHeight() { return this.clientHeight + 2; } });
  const panel = /** @type {any} */ ({ get offsetHeight() { return high; },
    querySelectorAll: () => shown.map(({ top, bottom }) => ({ offsetTop: top, offsetHeight: bottom - top })) });
  let told = 0;
  keepFit(box, panel, /** @type {any} */ ({ offsetHeight: 56 }), () => { told++; });
  on.drawn();
  deepEqual([box.style, told], [{}, 0], 'a closed menu is left alone');
  high = all;
  on.drawn();
  const most = 'min(var(--available-height, 100dvh), 26rem)';
  const cut = (/** @type {number} */ height) => `min(${most}, ${height + 2}px)`;
  equal(box.style.maxHeight, cut(openHeight(rows, all, 414)), 'its edges are outside the rows');
  deepEqual([box.style.scrollPaddingBlockStart, box.scrollTop], ['56px', 0], 'it opens at the top');
  equal(told, 1, 'the palette is told that the height is set');
  box.scrollTop = 40;
  // The popover is placed after the rows are drawn, and only then says that the window is low.
  [room, given] = [240, '240px'];
  on.placed();
  equal(box.style.maxHeight, cut(openHeight(rows, all, 238)), 'never past the edge of the window');
  equal(box.scrollTop, 40, 'and stays where the author has scrolled');
  box.style.maxHeight = '1px';
  on.placed();
  equal(box.style.maxHeight, '1px', 'the same room is not worked out again');
  room = 300;
  on.resize();
  equal(box.style.maxHeight, cut(openHeight(rows, all, 298)));
  shown = rows.slice(0, 1);
  high = 130;
  on.drawn();
  equal(box.style.maxHeight, most, 'what fits is not cut');
  box.scrollTop = 40;
  high = 0;
  on.drawn();
  high = all;
  on.drawn();
  equal(box.scrollTop, 0, 'opened again, it starts at the top');
});
