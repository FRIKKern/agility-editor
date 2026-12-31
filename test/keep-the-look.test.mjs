// Two blocks put side by side in an article change those two and nothing else: every other block keeps its markup,
// styles and place across the page, and the page keeps its typeface, on each surface. Undo brings the first page back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LIVE_CSS, renderLive } from '../scripts/lib/dev-live-page.mjs';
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
/** The section's own look, and each block outside the pair, without the rows it stands in and the space between it and
 * the pair (../src/geometry/row-air.js).
 * @param {Element} section @param {(node: Element) => string | undefined} idOf */
function look(section, idOf) {
  const kept = [...section.children].filter((node) => !['p1', 'img'].includes(idOf(node) ?? ''));
  assert.deepEqual(kept.map(idOf), ['h1', 'a1']);
  return { article: section.hasAttribute('data-article'), blocks: kept.map((node) => {
    const copy = /** @type {HTMLElement} */ (node.cloneNode(true));
    const across = copy.style.gridColumn; // The editor's; a reader's place is in the style sheet.
    copy.style.gridRow = copy.style.marginBlockStart = '';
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

/** The section's opening tag on each surface that has the readers' quote rule, Check page's own copy among them.
 * @param {any} page @param {string} frame @returns {Record<string, string>} */
function tags(page, frame) {
  const canvas = document.createElement('div');
  renderCanvas(canvas, page, frame, { selected: [], lifted: null, fitContent: true });
  // As scripts/lib/proof-canvas.mjs takes its copy of the editor's canvas.
  const copy = /** @type {HTMLElement} */ (canvas.cloneNode(false));
  copy.removeAttribute('style');
  renderCanvas(copy, page, frame, { selected: [], lifted: null, showTypeNames: false });
  const published = renderPageShape({ id: 'p', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
    sections: [page], fields: [], readingOrder: page.blocks.map((/** @type {any} */ { id }) => id) }).html;
  const drawn = { live: renderLive({ section: page }, frame), published,
    site: renderSitePage({ page: { title: 'T' }, parts: [{ slot: 'main', section: page }] }, {}, frame, '') };
  return { editor: /^<[^>]*>/.exec(canvas.outerHTML)?.[0] ?? '', copy: /^<[^>]*>/.exec(copy.outerHTML)?.[0] ?? '',
    ...Object.fromEntries(Object.entries(drawn).map(([name, html]) =>
      [name, /<section [^>]*data-section[^>]*>/.exec(html)?.[0] ?? ''])) };
}

test('one mark tells every surface whether quotes in one column may share their air', () => {
  const quote = (/** @type {string} */ id) => ({ id, type: 'quote', text: 'It was still dark.' });
  const stack = [[1, 1, 2, 9], [2, 1, 3, 9], [3, 1, 4, 9]];
  /** @type {[string, number[][], number[][], string][]} */ const cases = [
    ['stacked', [[1, 5, 2, 21], [2, 5, 3, 21]], stack, ''],
    ['stacked with an empty row between', [[1, 5, 2, 21], [4, 5, 5, 21]], stack, ''],
    ['stacked, one narrower', [[1, 5, 2, 21], [2, 9, 3, 13]], stack, ''],
    ['stacked, the other way round on the phone', [[1, 5, 2, 21], [2, 5, 3, 21]], [stack[1], stack[0]], ''],
    ['side by side', [[1, 5, 2, 13], [1, 13, 2, 21]], stack, 'columns'],
    ['side by side, one taller', [[1, 5, 4, 13], [2, 13, 3, 21]], stack, 'columns'],
    ['side by side below a quote', [[1, 5, 2, 21], [2, 5, 3, 13], [2, 13, 3, 21]], stack, 'columns'],
    ['overlapping below a quote', [[1, 5, 2, 21], [2, 5, 3, 15], [2, 10, 3, 21]], stack, 'columns'],
    ['side by side on the phone alone', [[1, 5, 2, 21], [2, 5, 3, 21]], [[1, 1, 2, 5], [1, 5, 2, 9]], 'columns'],
  ];
  for (const [name, wide, compact, mark] of cases) for (const chosen of [true, false]) {
    const page = startPage(), ids = wide.map((_, i) => `q${i}`);
    page.blocks = ids.map(quote);
    page.layout.article = chosen;
    for (const [frame, areas] of Object.entries({ wide, compact })) {
      page.layout.frames[frame].places = Object.fromEntries(ids.map((id, i) => [id, { area: areas[i] }]));
    }
    for (const frame of ['wide', 'compact']) for (const [surface, tag] of Object.entries(tags(page, frame))) {
      const says = / data-article(?:="([^"]*)")?[ >]/.exec(tag);
      assert.equal(says ? says[1] ?? '' : null, chosen ? mark : null, `${name}, ${chosen}, ${frame}, ${surface}`);
    }
  }
});

test('the rule for quotes in one column asks for that mark, and every other rule for the look alone', () => {
  const page = startPage(), published = renderPageShape({ id: 'p', draft: false, rev: '1',
    updatedAt: '2026-12-01T10:00:00Z', sections: [page], fields: [], readingOrder: ['h1', 'p1', 'img', 'a1'] }).css;
  for (const css of [LIVE_CSS, published]) {
    const strict = [...css.matchAll(/^.*\[data-article=.*$/gm)].map(([line]) => line);
    assert.equal(strict.length, 1);
    assert.match(strict[0], /\[data-article=""\] (\S+:has\(> blockquote\)) \+ \1 \{ padding-block-start: 0; \}$/);
    assert.ok(css.includes('[data-article] figcaption'));
  }
});
