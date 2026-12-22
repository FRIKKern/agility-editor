// Two blocks put side by side in an article change those two and nothing else: every other block keeps its markup,
// styles and place across the page, and the page keeps its typeface, on each surface. Undo brings the first page back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveCss, renderLiveHtml } from '../scripts/lib/live-page.mjs';
import { renderSitePage } from '../scripts/lib/site-live.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createController } from '../src/element/controller.js';

const { document } = new JSDOM('<div></div>').window;
const place = (/** @type {string} */ id, /** @type {number[]} */ area) => ({ op: 'place', frame: 'wide', id, area });
const COLUMNS = {
  halves: [place('p1', [4, 5, 7, 13]), place('img', [4, 13, 7, 21])],
  uneven: [place('p1', [4, 5, 7, 11]), place('img', [4, 11, 7, 25])],
};

/** @param {string} html */
const parse = (html) => new JSDOM(html).window.document;
/** The section's own look, and each block outside the pair, without the rows it stands in.
 * @param {Element} section @param {(node: Element) => string | undefined} idOf */
function look(section, idOf) {
  const kept = [...section.children].filter((node) => !['p1', 'img'].includes(idOf(node) ?? ''));
  assert.deepEqual(kept.map(idOf), ['h1', 'a1']);
  return { article: section.hasAttribute('data-article'), blocks: kept.map((node) => {
    const copy = /** @type {HTMLElement} */ (node.cloneNode(true));
    const across = copy.style.gridColumn; // The editor's; a reader's place is in the style sheet.
    copy.style.gridRow = '';
    return [copy.outerHTML, across];
  }) };
}
const marked = (/** @type {Element} */ node) =>
  node.querySelector('[data-block]')?.getAttribute('data-block') ?? undefined;
const section = (/** @type {string} */ html) => /** @type {Element} */ (parse(html).querySelector('[data-section]'));

const SURFACES = {
  editor(page, frame) {
    const canvas = document.createElement('div');
    renderCanvas(canvas, page, frame, { selected: [], lifted: null, fitContent: true });
    return { ...look(canvas, (node) => /** @type {HTMLElement} */ (node).dataset.blockId),
      style: canvas.style.cssText };
  },
  live: (page, frame) => look(section(renderLive({ section: page }, frame)), marked),
  site: (page) => look(section(renderSitePage({ page: { title: 'Test' }, parts: [{ slot: 'main', section: page }] },
    {}, null, '')), marked),
  published(page) {
    const { html } = renderPageShape({ id: 'page', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
      sections: [page], fields: [], readingOrder: page.blocks.map((/** @type {any} */ block) => block.id) });
    return look(section(html), marked);
  },
  // What Check page measures: the same tracks and reading type as the page itself.
  proof: (page, frame) => {
    const css = renderLiveCss(page, { frame }), html = renderLiveHtml(page);
    return { fitted: css.includes('row-gap: 0px'), body: css.includes('--agility-type-body: 1rem'),
      title: /<h1[^]*?<\/h1>/.exec(html)?.[0] };
  },
};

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

for (const [shape, ops] of Object.entries(COLUMNS)) for (const [name, read] of Object.entries(SURFACES)) {
  test(`${shape}: the ${name} page keeps its look when a column is made, undone and made again`, () => {
    for (const frame of ['wide', 'compact']) {
      const ctrl = mount(), before = read(ctrl.section, frame);
      assert.ok(before.article ?? before.fitted, 'the starting page looks like an article');
      assert.ok(ctrl.apply(ops, 'Side by side'));
      assert.notDeepEqual(ctrl.section, startPage());
      assert.deepEqual(read(ctrl.section, frame), before, `${frame}, side by side`);
      assert.ok(ctrl.undo());
      assert.deepEqual(ctrl.section.layout, startPage().layout);
      assert.deepEqual(read(ctrl.section, frame), before, `${frame}, one Undo`);
      assert.ok(ctrl.redo());
      assert.deepEqual(read(ctrl.section, frame), before, `${frame}, Redo`);
    }
  });
}

test('a page without the article choice looks as it did, with and without columns', () => {
  const page = startPage();
  delete page.layout.article;
  const alone = SURFACES.editor(page, 'wide');
  for (const { id, area } of COLUMNS.halves) page.layout.frames.wide.places[id].area = area;
  assert.deepEqual(SURFACES.editor(page, 'wide'), alone);
  for (const name of ['live', 'site', 'published']) assert.equal(SURFACES[name](page, 'wide').article, false, name);
});

test('only a quote whose neighbour in the code stands above it gives up its air', () => {
  const quote = (/** @type {string} */ id) => ({ id, type: 'quote', text: 'It was still dark.' });
  /** @type {[string, number[][], boolean[]][]} */ const cases = [
    ['stacked', [[1, 5, 2, 21], [2, 5, 3, 21]], [false, false]],
    ['stacked with an empty row between', [[1, 5, 2, 21], [4, 5, 5, 21]], [false, false]],
    ['stacked, one narrower', [[1, 5, 2, 21], [2, 9, 3, 13]], [false, false]],
    ['side by side', [[1, 5, 2, 13], [1, 13, 2, 21]], [false, true]],
    ['side by side, one taller', [[1, 5, 4, 13], [2, 13, 3, 21]], [false, true]],
    ['the end of one column and the start of the next', [[2, 5, 3, 13], [1, 13, 2, 21]], [false, true]],
    ['lower, in another column', [[1, 5, 2, 13], [2, 13, 3, 21]], [false, true]],
  ];
  for (const [name, areas, kept] of cases) {
    const page = startPage();
    page.blocks = [quote('a'), quote('b')];
    page.layout.frames.wide.places = { a: { area: areas[0] }, b: { area: areas[1] } };
    page.layout.frames.compact.places = { a: { area: [1, 1, 2, 9] }, b: { area: [2, 1, 3, 9] } };
    const { css } = renderPageShape({ id: 'p', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
      sections: [page], fields: [], readingOrder: ['a', 'b'] });
    const site = renderSitePage({ page: { title: 'T' }, parts: [{ slot: 'main', section: page }] }, {}, 'wide', '');
    const air = (/** @type {string} */ sheet) => [...sheet.matchAll(/:nth-child\(\d\)\{grid-area:[^}]*\}/g)]
      .map(([rule]) => rule.includes(';--quote-air:'));
    assert.deepEqual(air(renderLive({ section: page }, 'wide')), kept, `${name}, live`);
    assert.deepEqual(air(site), kept, `${name}, site`);
    // Compact, Wide, then both again for a browser without container queries.
    assert.deepEqual(air(css), [false, false, ...kept, false, false, ...kept], `${name}, published`);
  }
});
