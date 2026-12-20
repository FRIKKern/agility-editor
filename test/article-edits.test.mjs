import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { startPage } from '../scripts/lib/start-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { insertionOps } from '../src/chrome/palette-insertion.js';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { validateSection } from '../src/model/place.js';
import { applyInsertAfter } from '../src/ops/insert-after.js';
import { applyOp } from '../src/ops/place.js';

function insert(section, kind, after) {
  const plan = instantiateTemplate(kind, { section, doc: {}, schema: { type: 'page', fields: [] } });
  return insertionOps(section, plan, after).reduce((page, op) => op.op === 'insert-after'
    ? applyInsertAfter(page, op).section : applyOp(page, op).section, section);
}

function append(section) {
  return applyInsertAfter(section, {
    op: 'insert-after', afterId: 'a1', block: { id: 'note', type: 'paragraph', text: 'Last words.' },
  }).section;
}

function imageHeight(section, rows) {
  const { img, a1 } = section.layout.frames.compact.places;
  img.area = [6, 1, 6 + rows, 9];
  a1.area = [6 + rows, 1, 8 + rows, 9];
  return section;
}

function draw(section, frame) {
  assert.deepEqual(validateSection(section), []);
  const grid = new JSDOM('<div></div>').window.document.querySelector('div');
  const saved = structuredClone(section);
  renderCanvas(grid, section, frame, { selected: [], lifted: null, fitContent: true });
  assert.deepEqual(section, saved);
  return { row: grid.style.getPropertyValue('--agility-row'), gap: grid.style.rowGap,
    last: grid.lastElementChild.dataset.area };
}

for (const frame of ['wide', 'compact']) {
  const wide = frame === 'wide';
  const { row, gap } = draw(startPage(), frame);
  assert.match(row, /\/ 8\)$/);
  assert.equal(gap, '0px');

  for (const kind of ['heading', 'action']) {
    test('+ Block ' + kind + ' fills the article column and preserves the rhythm in ' + frame, () => {
      const page = insert(startPage(), kind);
      assert.deepEqual(draw(page, frame), { row, gap, last: wide ? '10,5,11,21' : '14,1,15,9' });
    });
  }

  test('an appended block gets a fallback row without changing the rhythm in ' + frame, () => {
    const page = append(startPage());
    assert.deepEqual(draw(page, frame), { row, gap, last: wide ? '10,1,11,25' : '14,1,15,9' });
  });

  test('bringing the wide image edge in one column preserves the rhythm in ' + frame, () => {
    const page = startPage();
    page.layout.frames.wide.places.img.area[3] = 20;
    assert.deepEqual(draw(page, frame), { row, gap, last: wide ? '9,5,10,21' : '12,1,14,9' });
  });

  test('growing the compact image from seven to eight rows preserves the rhythm in ' + frame, () => {
    const page = imageHeight(startPage(), 7);
    assert.deepEqual(draw(page, frame), { row, gap, last: wide ? '9,5,10,21' : '13,1,15,9' });
    assert.deepEqual(draw(imageHeight(page, 8), frame), { row, gap, last: wide ? '9,5,10,21' : '14,1,16,9' });
  });
}

test('an out-of-order wide composition keeps its authored rows even when every box is centred', () => {
  const page = startPage();
  [page.blocks[0], page.blocks[1]] = [page.blocks[1], page.blocks[0]];
  const { row, gap } = draw(page, 'wide');
  assert.equal(row, 'var(--bark-grid-row-m, var(--agility-row-m))');
  assert.equal(gap, '');
});

test('a narrow article image can be followed by an action without widening custom grids', () => {
  const page = startPage();
  page.layout.frames.wide.places.img.area = [6, 7, 9, 18];
  assert.equal(draw(insert(page, 'action', 'img'), 'wide').gap, '0px');
  page.layout.frames.wide.places.img.area = [6, 16, 9, 25];
  assert.equal(draw(insert(page, 'action'), 'wide').last, '10,5,11,13');
  assert.equal(draw(page, 'wide').gap, '');
});

test('a displaced paragraph cannot opt a manual grid into article sizing', () => {
  const page = startPage();
  page.layout.frames.wide.places.p1.area = [4, 4, 6, 20];
  assert.equal(draw(page, 'wide').gap, '');
});

test('a missing middle place still stacks last, so the wide page no longer follows reading order', () => {
  const page = startPage();
  delete page.layout.frames.wide.places.p1;
  assert.equal(draw(page, 'wide').gap, '');
});

test('a saved mobile stack keeps its own rhythm when wide reading order changes', () => {
  const page = startPage();
  const before = draw(page, 'compact');
  [page.blocks[0], page.blocks[1]] = [page.blocks[1], page.blocks[0]];
  assert.deepEqual(draw(page, 'compact'), before);
});
