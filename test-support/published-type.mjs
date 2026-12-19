// Check the two published renderers as well as the draft reader. Use the dev server's own asset
// origin for the BarkUI links, and the exact markup and CSS returned by each public renderer.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { LEVELS, WIDTHS } from '../feel/checks/type.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { drawPublished, resize } from './published-reader.mjs';
import { readerDocuments } from './reader-documents.mjs';
import { longestLine } from './reader-type-measure.mjs';

// Retain all four original documents. This extra guide exercises full rows of ordinary and very narrow text.
export function measureGuide() {
  const [, , walk, guide] = readerDocuments();
  guide.id = 'measure';
  guide.blocks.find((b) => b.id === 'again').href = '#measure';
  guide.blocks.push(walk.blocks.find((b) => b.id === 'invitation'),
    { id: 'narrow', type: 'paragraph', text: 'il'.repeat(160) },
    { id: 'mixed', type: 'paragraph', text: 'W'.repeat(120) + 'jí/’'.repeat(80) + 'W'.repeat(120) });
  return guide;
}

function siteSections(guide) {
  const empty = createM1Page();
  empty.title = 'Field notes';
  empty.blocks = [];
  for (const frame of Object.values(empty.layout.frames)) frame.places = {};
  return [guide, empty];
}

// Use the same paragraph on all three paths. Read real characters in the browser's line boxes.
export async function checkLines(t, tab, name, guide, width) {
  const lines = await tab.evaluate(`['invitation', 'narrow', 'mixed'].map((id) => {
    const p = document.querySelector('main p[data-block="' + id + '"]');
    const cell = p.closest('[data-section] > *'), style = getComputedStyle(cell);
    const lengths = [];
    return { id, text: p.textContent, longest: (${longestLine})(window, p, lengths), lengths,
      columns: [style.gridColumnStart, style.gridColumnEnd] };
  })`);
  t.diagnostic(`${name} ${width} invitation/narrow/mixed ${lines.map((l) => l.longest)}, prose ${lines[0].lengths}`);
  for (const { id, text, longest, columns, lengths } of lines) {
    equal(text, guide.blocks.find((b) => b.id === id).text);
    ok(text.length > 160);
    if (width === 1440) deepEqual(columns, ['1', '25']);
    const where = `${name} ${width} ${id} longest line: ${longest}`;
    ok(longest > 0 && longest <= 80, where);
    if (id === 'invitation' && width >= 1280) {
      // A short final line is normal. Check a typical complete line as well as the longest.
      const full = lengths.slice(0, -1).sort((a, b) => a - b);
      const median = full[Math.floor(full.length / 2)];
      ok(full.length >= 2 && median >= 60 && median <= 75, where + ', median: ' + median);
      ok(longest >= 60 && longest <= 75, where);
    }
  }
}

// Serialized into the published document. The site owns its tokens at the page boundary, standalone at :root.
/** @param {Window & typeof globalThis} view */
function measurePublished(view, longestLine, levels, probes) {
  const { document } = view;
  const main = document.querySelector('main'), root = document.documentElement;
  const parts = Array.from(document.querySelectorAll('[data-agility-page]'));
  const skins = parts.length ? parts.filter((el) => el instanceof view.HTMLElement) : [root];
  const size = (el) => parseFloat(view.getComputedStyle(el).fontSize);
  const headings = Array.from(main.querySelectorAll('h1,h2,h3,h4'));
  const prose = Array.from(document.querySelectorAll('p,li,figcaption'));
  const read = () => [size(main), ...prose.map(size), ...headings.map(size)];
  const tags = ['body', ...prose.map(() => 'body'), ...headings.map((h) => h.localName)];
  const sizes = read(), longest = longestLine(view, document.body);
  const tokens = levels.map((level) => '--agility-type-' + level);
  try {
    for (const skin of skins) tokens.forEach((name, i) => skin.style.setProperty(name, probes[i] + 'px'));
    return { sizes, tags, longest, changed: read(), width: view.innerWidth, root: size(root),
      title: main.querySelector('[data-live-empty] h2')?.textContent };
  } finally {
    for (const skin of skins) tokens.forEach((name) => skin.style.removeProperty(name));
  }
}

// Compare every instance with the already graded /live scale, including both H2s and the empty section title.
export async function publishedType(t, tab, name, rows, sweep) {
  const guide = measureGuide(), isSite = name === 'site';
  await drawPublished(tab, name, isSite ? siteSections(guide) : [guide], 16, 1440);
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
    deepEqual(seen.tags, [...Array(1 + paragraphs + (isSite ? 3 : 0)).fill('body'), ...outline]);
    if (width === 1440) {
      deepEqual(sizes, [16, 18, 24, 30, 40]);
      deepEqual(probes, [19, 23, 29, 37, 43]);
    }
    deepEqual(seen.sizes, seen.tags.map((tag) => sizes[LEVELS.indexOf(tag)]), name + ' sizes at ' + width);
    deepEqual(seen.changed, seen.tags.map((tag) => probes[LEVELS.indexOf(tag)]), name + ' tokens at ' + width);
    await checkLines(t, tab, name, guide, width);
    ok(seen.longest > 0 && seen.longest <= 80, name + ' longest line: ' + seen.longest);
  }
  await sweep(tab);
}

export async function standaloneZoom(t, tab) {
  await drawPublished(tab, 'standalone', [createM1Page()], 32, 160, 2);
  const seen = await tab.evaluate(`(() => {
    const grid = document.querySelector('[data-section]');
    const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat);
    const cells = [...grid.children].map((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      // Compare painted boxes and text fragments with the cell's border box.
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
