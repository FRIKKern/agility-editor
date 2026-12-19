// Check the two published renderers as well as the draft reader. Use the dev server's own asset
// origin for the BarkUI links, and the exact markup and CSS returned by each public renderer.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { LEVELS, WIDTHS } from '../feel/checks/type.mjs';
import { assetDocument, barkuiBaseCss } from '../scripts/lib/barkui-serve.mjs';
import { renderLiveCss, renderLiveHtml } from '../scripts/lib/live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createM1Page } from '../src/model/m1-page.js';
import { readingOrder } from '../src/model/place.js';
import { readerDocuments } from './reader-documents.mjs';
import { longestLine } from './reader-type-measure.mjs';

const resize = (tab, width, deviceScaleFactor = 1) => tab.send('Emulation.setDeviceMetricsOverride',
  { width, height: 900, deviceScaleFactor, mobile: false });

async function draw(tab, html, root = 16) {
  const { send, evaluate } = tab;
  await send('Page.setFontSizes', { fontSizes: { standard: root, fixed: Math.round(root * 13 / 16) } });
  await resize(tab, 1440);
  const url = new URL('/live', tab.server.url).href;
  equal((await send('Page.navigate', { url })).errorText, undefined);
  const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
  for (let i = 0; i < 300 && !await evaluate(ready).catch(() => false); i++) await pause(50);
  ok(await evaluate(ready), 'reader origin did not load');
  await evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close(); true`);
  for (let i = 0; i < 300 && !await evaluate(ready); i++) await pause(50);
  ok(await evaluate(ready), 'published page did not load');
  await evaluate('document.fonts.ready.then(() => true)');
  deepEqual(await evaluate('[innerWidth, document.documentElement.dataset.skin]'), [1440, 'neutral']);
}

// Retain all four original documents. This extra guide exercises full rows of ordinary and very narrow text.
export function measureGuide() {
  const [, , walk, guide] = readerDocuments();
  guide.id = 'measure';
  guide.blocks.find((b) => b.id === 'again').href = '#measure';
  guide.blocks.push(walk.blocks.find((b) => b.id === 'invitation'),
    { id: 'narrow', type: 'paragraph', text: 'il'.repeat(160) });
  return guide;
}

function standalone(section) {
  return renderLiveHtml(section, { cssHrefs: barkuiBaseCss })
    .replace('</head>', `<style>${renderLiveCss(section)}</style></head>`);
}

function site(guide) {
  const empty = createM1Page();
  empty.title = 'Field notes';
  empty.blocks = [];
  for (const frame of Object.values(empty.layout.frames)) frame.places = {};
  const page = renderPageShape({ id: 'home', draft: false, rev: 'r1', updatedAt: null,
    sections: [guide, empty], fields: [], readingOrder: readingOrder(guide) });
  equal(page.status, 200);
  return assetDocument(page.html, { css: page.css });
}

// Serialized into the published document. The site owns its tokens at the page boundary, standalone at :root.
/** @param {Window & typeof globalThis} view */
function measurePublished(view, longestLine, levels, probes) {
  const { document } = view;
  const main = document.querySelector('main'), root = document.documentElement;
  const skin = main.matches('[data-agility-page]') ? main : root;
  const size = (el) => parseFloat(view.getComputedStyle(el).fontSize);
  const headings = Array.from(main.querySelectorAll('h1,h2,h3,h4'));
  const prose = Array.from(main.querySelectorAll('p,li,figcaption'));
  const read = () => [size(main), ...prose.map(size), ...headings.map(size)];
  const tags = ['body', ...prose.map(() => 'body'), ...headings.map((h) => h.localName)];
  const lines = ['invitation', 'narrow'].map((id) => {
    const p = main.querySelector('p[data-block="' + id + '"]');
    const cell = p.closest('[data-section] > *'), style = view.getComputedStyle(cell);
    return { id, text: p.textContent, longest: longestLine(view, p),
      columns: [style.gridColumnStart, style.gridColumnEnd] };
  });
  const sizes = read(), longest = longestLine(view, main);
  const tokens = levels.map((level) => '--agility-type-' + level);
  try {
    tokens.forEach((name, i) => skin.style.setProperty(name, probes[i] + 'px'));
    return { sizes, tags, longest, lines, changed: read(), width: view.innerWidth, root: size(root),
      title: main.querySelector('[data-live-empty] h2')?.textContent };
  } finally {
    tokens.forEach((name) => skin.style.removeProperty(name));
  }
}

// Compare every instance with the already graded /live scale, including both H2s and the empty section title.
export async function publishedType(t, tab, name, rows, sweep) {
  const guide = measureGuide(), isSite = name === 'site';
  await draw(tab, isSite ? site(guide) : standalone(guide));
  const outline = ['h1', 'h2', 'h3', 'h4', 'h2'];
  if (isSite) outline.push('h2');
  const paragraphs = guide.blocks.filter((b) => b.type === 'paragraph').length;
  deepEqual(rows.map((r) => r.width), WIDTHS);
  for (const { width, sizes, probes } of rows) {
    await resize(tab, width);
    const seen = await tab.evaluate(`(${measurePublished})(window, ${longestLine},
      ${JSON.stringify(LEVELS)}, ${JSON.stringify(probes)})`);
    deepEqual([seen.width, seen.root], [width, 16]);
    if (isSite) equal(seen.title, 'Field notes');
    deepEqual(seen.tags, [...Array(1 + paragraphs + Number(isSite)).fill('body'), ...outline]);
    if (width === 1440) {
      deepEqual(sizes, [16, 18, 24, 30, 40]);
      deepEqual(probes, [19, 23, 29, 37, 43]);
    }
    deepEqual(seen.sizes, seen.tags.map((tag) => sizes[LEVELS.indexOf(tag)]), name + ' sizes at ' + width);
    deepEqual(seen.changed, seen.tags.map((tag) => probes[LEVELS.indexOf(tag)]), name + ' tokens at ' + width);
    t.diagnostic(`${name} ${width} sizes ${sizes}, invitation/narrow ${seen.lines.map((l) => l.longest)}`);
    for (const { id, text, longest, columns } of seen.lines) {
      equal(text, guide.blocks.find((b) => b.id === id).text);
      ok(text.length > 160);
      if (width === 1440) deepEqual(columns, ['1', '25']);
      ok(longest > 0 && longest <= 80, `${name} ${width} ${id} longest line: ${longest}`);
    }
    ok(seen.longest > 0 && seen.longest <= 80, name + ' longest line: ' + seen.longest);
  }
  await sweep(tab);
}

export async function standaloneZoom(t, tab) {
  await draw(tab, standalone(createM1Page()), 32);
  await resize(tab, 160, 2);
  const seen = await tab.evaluate(`(() => {
    const grid = document.querySelector('[data-section]');
    const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat);
    const cells = [...grid.children].map((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      // The image's transparent border coincides with its cell border. Compare painted boxes, including
      // that border, and text fragments with the cell's border box.
      const range = document.createRange();
      range.selectNodeContents(el);
      const fits = [...range.getClientRects()].every((r) => r.left >= left && r.right <= right);
      return { left, right, top, bottom, fits };
    });
    return { tracks, cells, width: innerWidth, scale: devicePixelRatio, scroll: document.documentElement.scrollWidth,
      body: parseFloat(getComputedStyle(document.body).fontSize) };
  })()`);
  t.diagnostic(JSON.stringify(seen));
  deepEqual([seen.width, seen.scale, seen.body, seen.scroll], [160, 2, 32, 160]);
  equal(seen.tracks.length, 8);
  ok(seen.tracks.every((width) => width > 0));
  equal(seen.cells.length, 4);
  for (const [i, { left, right, top, bottom, fits }] of seen.cells.entries()) {
    ok(left >= 0 && right > left && right <= 160);
    ok(bottom > top && (!i || top >= seen.cells[i - 1].bottom));
    ok(fits);
  }
}
