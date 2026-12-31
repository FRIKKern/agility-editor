// A row of three in an article stands side by side only where three equal columns get 200 px, or 120 where all are
// numbers. Below that the page shows its Compact layout, in the middle. One number says where, and the editor, readers
// and Check page all use it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveCss } from '../scripts/lib/live-page.mjs';
import { renderSitePage } from '../scripts/lib/site-live.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { frameAt } from '../src/chrome/canvas-fit.js';
import { columnLimit, wideFrom } from '../src/geometry/column-limit.js';

/** The starting page with `count` texts beside each other, each `span` grid columns wide.
 * @param {number} count @param {number} span @param {(section: any) => void} [edit] */
function page(count, span, edit = () => {}) {
  const section = startPage(), left = 1 + Math.floor((24 - count * span) / 2);
  for (let i = 0; i < count; i++) {
    const id = `c${i}`, from = left + i * span;
    section.blocks.push({ id, type: 'paragraph', text: `Column ${i + 1}` });
    section.layout.frames.wide.places[id] = { area: [12, from, 13, from + span] };
    section.layout.frames.compact.places[id] = { area: [20 + i, 1, 21 + i, 9] };
  }
  edit(section);
  return section;
}
const numbers = (/** @type {any} */ section) => section.blocks.slice(-3).forEach((/** @type {any} */ block) =>
  Object.assign(block, { type: 'callout', tone: 'metric', title: '48%' }));
const four = (/** @type {any} */ section) => [0, 1, 2, 3].forEach((i) => {
  section.blocks.push({ id: `f${i}`, type: 'callout', tone: 'metric', title: '48%', text: 'plots' });
  section.layout.frames.wide.places[`f${i}`] = { area: [30, 5 + 4 * i, 31, 9 + 4 * i] };
  section.layout.frames.compact.places[`f${i}`] = { area: [40 + i, 1, 41 + i, 9] };
});
/** Rows of `count` columns with a picture, a heading and a text each, but for the `gone` ones, and `more` texts under
 * some. Read column by column, or row by row. @param {number} count @param {string[]} gone @param {number[]} [more]
 * @param {boolean} [rows] */
function parts(count, gone, more = [], rows = false) {
  const section = startPage(), span = count === 3 ? 6 : 4, left = count === 3 ? 4 : 5;
  /** @type {any[]} */ const all = [];
  for (let c = 0; c < count; c++) for (let r = 0; r < 3 + (more.includes(c) ? 1 : 0); r++) {
    const id = `${c}${r}`;
    const type = ['figure', 'heading', 'paragraph'][r] ?? 'paragraph';
    if (!gone.includes(id)) all.push({ c, r, block: { id, type } });
  }
  if (rows) all.sort((a, b) => a.r - b.r || a.c - b.c);
  all.forEach(({ c, r, block }, i) => {
    section.blocks.push(block);
    section.layout.frames.wide.places[block.id] = { area: [12 + r, left + c * span, 13 + r, left + (c + 1) * span] };
    section.layout.frames.compact.places[block.id] = { area: [20 + i, 1, 21 + i, 9] };
  });
  return section;
}
const PAGES = {
  'the starting page': [startPage(), 0],
  'three': [page(3, 6), 61.5],
  'three, with large gaps': [page(3, 6, (s) => { s.layout.grid.gap = 'token:gap.l'; }), 63],
  'three wide ones': [page(3, 8), 0],
  'three uneven ones': [page(3, 6, (s) => { s.layout.frames.wide.places.c0.area = [12, 6, 13, 10]; }), 61.5],
  'three narrow ones': [page(3, 4), 61.5],
  'three numbers': [page(3, 6, numbers), 0],
  'two numbers and a text': [page(3, 6, (s) => { numbers(s); s.blocks.at(-1).tone = 'note'; }), 61.5],
  'four, the last without its text': [parts(4, ['32']), 0],
  'four, three of them longer': [parts(4, [], [0, 1, 2]), 0],
  'four, the first without its picture': [parts(4, ['00']), 0],
  'four read row by row, the last without its text': [parts(4, ['32'], [], true), 0],
  'four, only two with a text': [parts(4, ['22', '32']), 0],
  'three, the last without its text': [parts(3, ['22']), 61.5],
  'three, the first longer': [parts(3, [], [0]), 61.5],
  'three, a picture gone in one and the words in the next': [parts(3, ['10', '21', '22']), 61.5],
  'four, a picture gone in one and the heading in the next': [parts(4, ['20', '31']), 0],
  'two': [page(2, 8), 0],
  'four': [page(4, 4), 0],
  'three, and four further down': [page(3, 6, four), 61.5],
  'three on a page without the article choice': [page(3, 6, (s) => { delete s.layout.article; }), 0],
};
const published = (/** @type {any} */ section) => renderPageShape({ id: 'p', draft: false, rev: '1',
  updatedAt: '2026-12-01T10:00:00Z', sections: [section], fields: [],
  readingOrder: section.blocks.map((/** @type {any} */ { id }) => id) }).css;
const READERS = {
  live: (section) => renderLive({ section }, null),
  site: (section) => renderSitePage({ page: { title: 'T' }, parts: [{ slot: 'main', section }] }, {}, null, ''),
  published, proof: (section) => renderLiveCss(section),
};

test('the limit is where three columns get 200 px each, with the page’s own margins and gaps', () => {
  for (const [name, [section, limit]] of Object.entries(PAGES)) assert.equal(columnLimit(section), limit, name);
  // 984 px: the page's 40 px of padding, 23 gaps of 16 and 24 columns of 24. Six of those and their gaps hold 200 px.
  const column = (984 - 40 - 23 * 16) / 24;
  assert.equal(6 * column + 5 * 16 - 24, 200);
  assert.equal(wideFrom(page(3, 6)), 984);
  assert.equal(wideFrom(startPage()), 768);
  assert.equal(columnLimit(null), 0);
  assert.equal(columnLimit(page(3, 6, (s) => { s.blocks.pop(); })), 0, 'a place whose block is gone is no column');
  const flat = page(3, 6, (s) => { s.layout.frames.wide.places.c0.area = [12, 7, 13, 7]; });
  assert.equal(columnLimit(flat), 0, 'and so is one with no width');
});

// Every way to leave out blocks of three lines, where no column and no line is empty, between two texts across them all.
for (const [count, shapes] of [[3, 265], [4, 2161]]) {
  test(`a row of ${count} counts as ${count}, whichever blocks its columns lack`, () => {
    const all = Array.from({ length: count * 3 }, (_, i) => `${Math.floor(i / 3)}${i % 3}`);
    const wrong = [];
    let tried = 0;
    for (let bits = 1; bits < 2 ** all.length; bits++) {
      const left = all.filter((_, i) => bits & 1 << i), gone = all.filter((id) => !left.includes(id));
      if (new Set(left.map((id) => id[0])).size < count || new Set(left.map((id) => id[1])).size < 3) continue;
      tried++;
      // One block on each line stands beside nothing, so there is no row to set a limit for.
      const want = count === 3 && left.length > 3 ? 61.5 : 0;
      for (const [from, to] of [[5, 21], [1, 25]]) {
        const section = parts(count, gone);
        for (const [id, at] of [['above', 11], ['below', 15]]) {
          section.blocks.push({ id, type: 'paragraph', text: 'Across' });
          section.layout.frames.wide.places[id] = { area: [at, from, Number(at) + 1, to] };
        }
        if (columnLimit(section) !== want) wrong.push(`${from}: without ${gone.join(' ')}`);
      }
    }
    assert.equal(tried, shapes);
    assert.deepEqual(wrong, []);
  });
}

for (const [name, css] of Object.entries(READERS)) {
  test(`the ${name} page goes over at the limit, and any other page is as it was`, () => {
    for (const [what, [section, limit]] of Object.entries(PAGES)) {
      const sheet = css(section);
      const queries = [...sheet.matchAll(/^\s*@container (?:agility-)?page (.+) \{$/gm)].map((m) => m[1]);
      assert.equal(queries.length, 2, what);
      assert.equal(queries[0].endsWith(` or (${limit}rem > width)`), limit > 0, `${what}: ${queries[0]}`);
      assert.equal(queries[1].endsWith(` and (width >= ${limit}rem)`), limit > 0, `${what}: ${queries[1]}`);
      assert.equal(sheet.split('max-inline-size:40rem').length - 1, limit ? 2 : 0, `${what}: with and without queries`);
      assert.equal(sheet.includes(`(min-width: ${limit ? limit * 16 : 768}px)`), true, what);
      assert.equal(/rem\) \{/.test(sheet), limit > 0, `${what}: no other query in rem`);
    }
  });
}

test('the editor goes over at the same width, and keeps the narrower layout in the middle', () => {
  const canvas = new JSDOM('<div></div>').window.document.querySelector('div');
  canvas.ownerDocument.documentElement.style.fontSize = '16px';
  for (const [name, [section, limit]] of Object.entries(PAGES)) {
    for (const frame of ['wide', 'compact']) {
      renderCanvas(canvas, section, frame, { selected: [], lifted: null, fitContent: true });
      const from = wideFrom(section), inset = canvas.style.getPropertyValue('--agility-inset');
      assert.deepEqual([frameAt(from - 1, canvas), frameAt(from, canvas)], ['compact', 'wide'], `${name} in ${frame}`);
      assert.equal(inset.startsWith('max('), limit > 0 && frame === 'compact', `${name} in ${frame}: ${inset}`);
    }
  }
  renderCanvas(canvas, null, 'wide', { selected: [], lifted: null });
  assert.equal(frameAt(768, canvas), 'wide', 'an empty canvas has no limit');
});
