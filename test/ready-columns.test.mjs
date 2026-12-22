// Two and three ready-made columns from + Block, in an article: equal columns at the text's edge, one gap more above
// and below the row, one column at a time on the phone and in every reading order, and one Undo for all of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveCss } from '../scripts/lib/live-page.mjs';
import { renderSitePage } from '../scripts/lib/site-live.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { articleRows } from '../src/chrome/article-rows.js';
import { insertionOps } from '../src/chrome/palette-insertion.js';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { starterNotes } from '../src/core/starter-words.js';
import { createController } from '../src/element/controller.js';
import { columnLimit } from '../src/geometry/column-limit.js';
import { rowAir } from '../src/geometry/row-air.js';
import { transformWebToMail } from '../src/ops/mail-transform.js';

function mount() {
  const ctrl = createController({
    getContract: () => '0.1', getFrame: () => 'wide', isReadOnly: () => false, onRender() {}, onSyncChrome() {},
    onSyncSelection() {}, onFocusSelected() {}, onSay() {}, onPreview() {}, onEmit(type, detail) {
      if (type === 'error') assert.fail(detail.message);
    },
  });
  ctrl.setSection(startPage());
  return ctrl;
}
/** @param {any} ctrl @param {string} id @param {string} [after] @returns {string[]} the new blocks */
function add(ctrl, id, after) {
  const section = ctrl.section;
  const plan = instantiateTemplate(id, { section, doc: {}, schema: { type: 'page', fields: [] } });
  assert.ok(ctrl.apply(insertionOps(section, plan, after), plan.label));
  return plan.blockIds;
}
const areas = (/** @type {any} */ section, /** @type {string} */ frame, /** @type {string[]} */ ids) =>
  ids.map((id) => section.layout.frames[frame].places[id].area.join());
const COLUMNS = { 'two-columns': [[5, 13], [13, 21]], 'three-columns': [[4, 10], [10, 16], [16, 22]] };

for (const [id, across] of Object.entries(COLUMNS)) {
  test(`${id}: equal columns below the picture, each read whole before the next, and one Undo`, () => {
    const ctrl = mount(), before = ctrl.section, ids = add(ctrl, id, 'img'), { section } = ctrl;
    assert.deepEqual(section.blocks.map((/** @type {any} */ b) => b.id), ['h1', 'p1', 'img', ...ids, 'a1']);
    // The picture ends on row 9. Each column has a row for its picture, its heading and its text.
    assert.deepEqual(areas(section, 'wide', ids), across.flatMap(([from, to]) =>
      [0, 1, 2].map((row) => [9 + row, from, 10 + row, to].join())));
    assert.deepEqual(areas(section, 'wide', ['h1', 'p1', 'img', 'a1']), ['1,5,4,21', '4,5,6,21', '6,5,9,21',
      '12,5,13,21'], 'only what is below moves down');
    assert.deepEqual(areas(section, 'compact', ids), ids.map((_, i) => [12 + i, 1, 13 + i, 9].join()));
    assert.equal(columnLimit(section), across.length === 3 ? 61.5 : 0);
    assert.ok(ctrl.undo());
    assert.deepEqual(ctrl.section, before);
  });

  test(`${id}: what comes after the row starts at the text's own edge, and a second row fits too`, () => {
    const ctrl = mount();
    add(ctrl, id);
    const [text] = add(ctrl, 'paragraph'), more = add(ctrl, id);
    assert.deepEqual(areas(ctrl.section, 'wide', [text]), ['13,5,14,21']);
    assert.deepEqual(areas(ctrl.section, 'wide', more.slice(0, 1)), [`14,${across[0][0]},15,${across[0][1]}`]);
  });

  test(`${id}: Check page counts every word not filled in`, () => {
    const ctrl = mount(), ids = add(ctrl, id);
    const noted = starterNotes(ctrl.section.blocks).map(({ blockId }) => blockId).filter((note) => ids.includes(note));
    assert.deepEqual(noted, ids.filter((one) => !one.includes('-picture-')));
  });
}

test('the email keeps two beside each other and puts three below each other, in the page’s order', () => {
  for (const [id, across] of Object.entries(COLUMNS)) {
    const ctrl = mount(), ids = add(ctrl, id), { bands, chunks } = transformWebToMail(ctrl.section);
    assert.deepEqual(bands.map(({ widths }) => widths), across.length === 2 ? [[256, 256]] : []);
    const sent = chunks.flatMap(({ nodes }) => nodes.map((/** @type {any} */ node) => node.id));
    assert.deepEqual(sent.filter((/** @type {string} */ one) => ids.includes(one)), ids);
  }
});

const ABOVE = ';margin-block-start:var(--agility-gap-m)', BELOW = ';margin-block-end:var(--agility-gap-m)';

test('a row gets one gap more above and below: on what opens it and what ends it, never at the page’s edge', () => {
  const ctrl = mount(), first = add(ctrl, 'two-columns', 'img');
  const read = (/** @type {string[]} */ ids, frame = 'wide') => ids.map(rowAir(ctrl.section, frame));
  assert.deepEqual(read(first), [ABOVE, '', BELOW, ABOVE, '', BELOW]);
  assert.deepEqual(read(['h1', 'p1', 'img', 'a1']), ['', '', '', '']);
  assert.deepEqual(read(first, 'compact'), ['', '', '', '', '', ''], 'the phone has no row');
  // A second row right under it: the space between them is given once. It ends the page once the link is gone.
  const second = add(ctrl, 'two-columns', first[5]);
  assert.deepEqual(read(second), ['', '', BELOW, '', '', BELOW]);
  assert.ok(ctrl.apply({ op: 'remove-block', id: 'a1' }, 'Delete'));
  assert.deepEqual(read(second), ['', '', '', '', '', '']);
  const free = ctrl.section;
  delete free.layout.article;
  assert.deepEqual(first.map(rowAir(free, 'wide')), ['', '', '', '', '', ''], 'only in an article');
  assert.equal(rowAir(null, 'wide')('x'), '');
});

test('every surface draws that space, and a quote’s own stands for it where readers have one', () => {
  const ctrl = mount(), ids = add(ctrl, 'two-columns', 'img');
  assert.ok(ctrl.apply([{ op: 'insert-after', afterId: ids[2], block: { id: 'q', type: 'quote', text: 'Dark.' } },
    { op: 'place', frame: 'wide', id: ids[0], area: [10, 5, 11, 13] },
    { op: 'place', frame: 'wide', id: 'q', area: [9, 5, 10, 13] }], 'Quote on top'));
  const section = ctrl.section, at = (/** @type {string} */ id) =>
    section.blocks.findIndex((/** @type {any} */ block) => block.id === id) + 1;
  const { document } = new JSDOM('').window, spaced = ids[3];
  for (const [fitContent, quote] of [[true, true], [false, false]]) {
    const canvas = document.createElement('div');
    renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, fitContent });
    const style = (/** @type {string} */ id) =>
      canvas.querySelector(`[data-block-id="${id}"]`)?.getAttribute('style')?.includes('margin-block-start');
    assert.deepEqual([style(spaced), style('q'), style('h1')], [true, quote, false], `fit ${fitContent}`);
  }
  const published = renderPageShape({ id: 'p', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
    sections: [section], fields: [], readingOrder: section.blocks.map((/** @type {any} */ { id }) => id) }).css;
  const site = renderSitePage({ page: { title: 'T' }, parts: [{ slot: 'main', section }] }, {}, 'wide', '');
  for (const [name, css] of Object.entries({ live: renderLive({ section }, 'wide'), published, site,
    proof: renderLiveCss(section, { frame: 'wide' }) })) {
    const rule = (/** @type {string} */ id) =>
      new RegExp(`:nth-child\\(${at(id)}\\) ?\\{[^}]*margin-block-start`).test(css);
    assert.deepEqual([rule(spaced), rule('q'), rule('h1')], [true, false, false], name);
  }
});

test('a layout whose parts stand below each other gets a row each, and uneven columns become equal', () => {
  assert.deepEqual(articleRows([[1, 1, 2, 21], [2, 1, 3, 17]], 24), [[1, 5, 2, 21], [2, 5, 3, 21]]);
  assert.deepEqual(articleRows([[1, 1, 2, 11], [2, 1, 3, 11], [1, 12, 4, 23]], 24),
    [[1, 5, 2, 13], [2, 5, 3, 13], [1, 13, 4, 21]], 'Split feature');
  assert.deepEqual(articleRows([[3, 1, 4, 8], [3, 8, 4, 15], [3, 15, 4, 22]], 24),
    [[1, 4, 2, 10], [1, 10, 2, 16], [1, 16, 2, 22]], 'Metric strip');
  assert.deepEqual(articleRows([[1, 1, 2, 9], [2, 1, 4, 9]], 8), [[1, 1, 2, 9], [2, 1, 3, 9]], 'the phone');
});
