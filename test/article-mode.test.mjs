import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveCss } from '../scripts/lib/live-page.mjs';
import { renderSitePage } from '../scripts/lib/site-live.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { articleColumn, articleLook } from '../src/canvas/frames.js';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { insertionOps } from '../src/chrome/palette-insertion.js';
import { instantiateTemplate, listBlockTemplates } from '../src/core/block-templates.js';
import { createController } from '../src/element/controller.js';
import { validateSection } from '../src/model/place.js';

const grid = new JSDOM('<div></div>').window.document.querySelector('div');
const frames = ['wide', 'compact'];
function mount(frame = 'wide', ids = [], section = startPage(), contract = '0.1') {
  const ctrl = createController({
    getContract: () => contract, getFrame: () => frame, isReadOnly: () => false, onRender() {},
    onSyncChrome() {}, onSyncSelection() {},
    onFocusSelected() {}, onSay() {}, onPreview() {}, onEmit(type, detail) {
      if (type === 'error') assert.fail(detail.message);
    },
  });
  ctrl.setSection(section);
  ctrl.select(ids);
  return ctrl;
}

function check(page, fitted = true, ordered = fitted) {
  assert.deepEqual(validateSection(page), []);
  for (const frame of frames) {
    renderCanvas(grid, page, frame, { selected: [], lifted: null, fitContent: true });
    assert.equal(grid.style.rowGap, fitted ? '0px' : '', frame);
    assert.equal(grid.style.getPropertyValue('--agility-row').endsWith('/ 8)'), fitted, frame);
  }
  assert.equal(articleLook(page), fitted, 'look');
  assert.equal(articleColumn(page), ordered, 'palette');
}

function readers(section, fitted) {
  const published = renderPageShape({ id: 'article', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
    sections: [section], fields: [], readingOrder: section.blocks.map(block => block.id) });
  assert.equal(published.status, 200);
  const site = renderSitePage({ page: { title: 'Test' }, parts: [{ slot: 'main', section }] }, {}, null, '');
  for (const html of [published.html, renderLive({ section }, null), site]) {
    assert.equal(/<section [^>]*data-article\b/.test(html), fitted);
  }
  assert.equal(renderLiveCss(section).includes('row-gap: 0px'), fitted);
}

function replay(ctrl, ordered = true) {
  check(ctrl.section, true, ordered);
  assert.ok(ctrl.undo());
  check(ctrl.section);
  assert.ok(ctrl.redo());
  check(ctrl.section, true, ordered);
}

const TWO = [[5, 13], [13, 21]], THREE = [[4, 10], [10, 16], [16, 22]];
/** The layouts whose parts stand beside each other, and where their columns are. */
const BESIDE = { 'two-columns': TWO, 'split-feature': TWO, 'three-columns': THREE, 'metric-strip': THREE };
/** @param {any} ctrl @param {string} kind @param {string} [after] */
function add(ctrl, kind, after) {
  const section = ctrl.section;
  const plan = instantiateTemplate(kind, { section, doc: {}, schema: { type: 'page', fields: [] } });
  assert.ok(ctrl.apply(insertionOps(section, plan, after), plan.label));
  for (const frame of frames) {
    const { places } = ctrl.section.layout.frames[frame];
    // Parts that stand beside each other get equal columns: two fill the text's width, three go a step past it.
    const across = frame === 'wide' ? BESIDE[kind] ?? [[5, 21]] : [[1, 9]];
    const ends = across.map(() => 1), seen = new Set();
    for (const id of plan.blockIds) {
      const [top, left, bottom, right] = places[id].area;
      const column = across.findIndex(([from, to]) => from === left && to === right);
      assert.ok(column >= 0, `${kind} ${frame}: ${id} at ${left} to ${right}`);
      assert.ok(top >= ends[column], id);
      ends[column] = bottom;
      seen.add(column);
    }
    assert.equal(seen.size, across.length, `${kind} ${frame}: every column has something in it`);
  }
}

for (const { id } of listBlockTemplates()) {
  test('+ ' + id + ' stays in the column at every insertion point, including compound templates', () => {
    for (const after of [undefined, 'h1', 'p1', 'img', 'a1']) {
      const ctrl = mount();
      add(ctrl, id, after);
      replay(ctrl, !BESIDE[id]);
    }
  });
}

for (const [frame, ids, key, count = 1, shiftKey = false] of [
  ['wide', ['p1'], 'ArrowDown', 6],
  ['compact', ['p1'], 'ArrowDown', 9],
  ['wide', ['p1'], 'ArrowRight'],
  ['wide', ['p1', 'img'], 'ArrowRight'],
  ['wide', ['h1', 'p1', 'img', 'a1'], 'ArrowRight'],
  ['wide', ['img'], 'ArrowRight', 1, true],
  ['wide', ['img'], 'ArrowLeft', 1, true],
  ['wide', ['h1'], 'ArrowDown', 1, true],
  ['compact', ['img'], 'ArrowDown', 1, true],
]) {
  test([frame, ids, shiftKey ? 'Space, Shift+' : 'Alt+', key, count].join(' '), () => {
    const ctrl = mount(frame, ids);
    const before = structuredClone(ctrl.section);
    if (shiftKey) ctrl.handleKey({ key: ' ' });
    for (let i = 0; i < count; i++) ctrl.handleKey({ key, shiftKey, altKey: !shiftKey });
    if (shiftKey) ctrl.handleKey({ key: ' ' });
    ctrl.finishKeyRun();
    assert.notDeepEqual(ctrl.section, before);
    if (shiftKey) {
      const index = key === 'ArrowDown' ? 2 : 3;
      const edge = page => page.layout.frames[frame].places[ids[0]].area[index];
      assert.equal(edge(ctrl.section), edge(before) + (key === 'ArrowLeft' ? -1 : 1));
    }
    replay(ctrl);
  });
}

test('changing reading order alone leaves both grids fitted', async () => {
  const ctrl = mount('wide', [], startPage(), '0.2');
  let rev = 0;
  ctrl.accept = () => ({ rev: 'r' + ++rev, field_revs: {} });
  assert.ok(ctrl.apply({ op: 'move-block', section: ctrl.section.id, id: 'p1', to: 2 }, 'Move'));
  await setImmediate();
  assert.equal(ctrl.section.blocks[2].id, 'p1');
  check(ctrl.section);
  for (const step of ['undo', 'redo']) {
    assert.ok(ctrl[step]());
    await setImmediate();
    check(ctrl.section);
  }
});

test('deleting down to one block keeps both frames fitted', () => {
  const ctrl = mount();
  for (const id of ['a1', 'img', 'p1']) {
    assert.ok(ctrl.apply({ op: 'remove-block', id }, 'Delete', { ids: [id], focus: false, report() {} }));
    replay(ctrl);
  }
  assert.equal(ctrl.section.blocks.length, 1);
});

for (const [name, edit] of Object.entries({
  unplaced: ctrl => ctrl.apply({ op: 'insert-after', afterId: 'a1',
    block: { id: 'note', type: 'paragraph', text: 'Note' } }, 'Add'),
  pair(ctrl) {
    ctrl.select(['p1', 'img']);
    ctrl.handleKey({ key: 'ArrowRight', altKey: true });
    ctrl.finishKeyRun();
  },
  lead(ctrl) {
    const page = startPage();
    page.layout.relations = [{ rel: 'lead', block: 'h1' }];
    ctrl.setSection(page);
  },
  card: ctrl => add(ctrl, 'callout-card'),
  list: ctrl => add(ctrl, 'list'),
})) {
  test(name + ' keeps the next heading and action in the same column', () => {
    const ctrl = mount();
    edit(ctrl);
    check(ctrl.section);
    for (const kind of ['heading', 'action']) {
      add(ctrl, kind);
      check(ctrl.section);
    }
  });
}

test('two blocks side by side keep the look on every surface and rest only the order, and undo restores it', () => {
  const ctrl = mount();
  const place = (id, area) => ({ op: 'place', frame: 'wide', id, area });
  assert.ok(ctrl.apply([place('p1', [4, 5, 7, 13]), place('img', [4, 13, 7, 21])], 'Split'));
  check(ctrl.section, true, false);
  assert.equal(grid.hasAttribute('data-article-flow'), false, 'moves and keys are still the free grid’s');
  readers(ctrl.section, true);
  assert.ok(ctrl.undo());
  check(ctrl.section);
  assert.equal(grid.hasAttribute('data-article-flow'), true);
  readers(ctrl.section, true);
  assert.ok(ctrl.redo());
  check(ctrl.section, true, false);
});

test('the starter saves its mode, and an identical unmarked page keeps normal grid tracks and template widths', () => {
  const page = JSON.parse(JSON.stringify(startPage()));
  assert.equal(page.layout.article, true);
  check(page);
  readers(page, true);
  delete page.layout.article;
  check(page, false);
  readers(page, false);
  const ctrl = mount('wide', [], page);
  const plan = instantiateTemplate('action', { section: page, doc: {}, schema: { type: 'page', fields: [] } });
  assert.ok(ctrl.apply(insertionOps(page, plan), plan.label));
  assert.deepEqual(ctrl.section.layout.frames.wide.places[plan.blockIds[0]].area, [10, 5, 11, 13]);
});

test('the review table of arrow moves and resizes retains article tracks for every block in both frames', () => {
  for (const frame of frames) {
    for (const id of ['h1', 'p1', 'img', 'a1']) {
      for (const shiftKey of [false, true]) {
        for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
          const ctrl = mount(frame, [id]);
          ctrl.handleKey({ key: ' ' });
          ctrl.handleKey({ key, shiftKey });
          ctrl.handleKey({ key: ' ' });
          ctrl.finishKeyRun();
          check(ctrl.section);
        }
      }
    }
  }
});

test('two compact resize gestures grow the image to seven and eight rows without editing the action by hand', () => {
  const ctrl = mount('compact', ['img']);
  for (const rows of [7, 8]) {
    ctrl.handleKey({ key: ' ' });
    ctrl.handleKey({ key: 'ArrowDown', shiftKey: true });
    ctrl.handleKey({ key: ' ' });
    ctrl.finishKeyRun();
    const [top, , end] = ctrl.section.layout.frames.compact.places.img.area;
    assert.equal(end - top, rows);
    replay(ctrl);
  }
});

test('the full-width, offset and spaced stacks in the review table retain their mode on reload', () => {
  for (const [left, right] of [[1, 25], [4, 22], [5, 25], [1, 17], [6, 22]]) {
    const page = startPage();
    const places = page.layout.frames.wide.places;
    for (const { area } of Object.values(places)) {
      if (area === places.img.area || right - left === 16) {
        area[1] = left;
        area[3] = right;
      }
    }
    places.a1.area[0]++;
    places.a1.area[2]++;
    const ctrl = mount('wide', [], JSON.parse(JSON.stringify(page)));
    check(ctrl.section);
    add(ctrl, 'hero');
    check(ctrl.section);
  }
});

test('editor and proof grids carry the reader marker through redraws, clones and empty states', () => {
  const page = startPage();
  for (const frame of frames) {
    const state = { selected: [], lifted: null };
    for (const active of [true, false, true]) {
      if (active) page.layout.article = true;
      else delete page.layout.article;
      renderCanvas(grid, page, frame, { ...state, fitContent: true });
      assert.equal(grid.hasAttribute('data-article'), active);
      const copy = grid.cloneNode(false);
      copy.removeAttribute('style');
      copy.toggleAttribute('data-article', !active);
      renderCanvas(copy, page, frame, { ...state, showTypeNames: false });
      assert.equal(copy.hasAttribute('data-article'), active);
      assert.equal(copy.style.rowGap, '');
      assert.equal(/<section [^>]*data-article\b/.test(renderLive({ section: page }, frame)), active);
      renderCanvas(copy, { ...page, blocks: [] }, frame, state);
      assert.equal(copy.hasAttribute('data-article'), false);
      renderCanvas(grid, null, frame, { ...state, fitContent: true });
      assert.equal(grid.hasAttribute('data-article'), false);
    }
  }
});
