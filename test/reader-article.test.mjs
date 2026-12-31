// Replay the ordinary matrix runs with the outer article column included. Painted lines belong to browser CI.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LIVE_CSS, renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { startPage } from '../scripts/lib/start-page.mjs';
import { EDITOR_RULES, insetRules, readerRules } from '../test-support/line-rules.mjs';
import { readerDocuments } from '../test-support/reader-documents.mjs';
import { measuredStyle, measureWidth } from '../src/canvas/reader-type.js';
import { PAPER, QUOTE } from '../src/canvas/prose.js';
import { labels } from '../test-support/type-law.mjs';
import { matrix, ordinary } from '../test-support/type-matrix.mjs';
import { replay } from '../test-support/type-metrics.mjs';
import { resolve } from '../test-support/type-proof.mjs';
import { units } from '../test-support/type-units.mjs';
import { reference } from '../test-support/type-wrap.mjs';

const { section } = matrix(ordinary);
const { document } = new JSDOM(renderLive({ section }, 'wide')).window;
const site = renderPageShape({ id: 'article', draft: false, rev: 'test', updatedAt: '2026-12-01T10:00:00Z',
  sections: [section], fields: [], readingOrder: section.blocks.map(block => block.id) }, { frame: 'wide' });
equal(site.status, 200);
const page = new JSDOM(site.html).window.document;
const canvas = document.createElement('div');
renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, showTypeNames: false });
const layout = readFileSync(new URL('../src/chrome/layout.css', import.meta.url), 'utf8');
const faces = replay(units, labels);
// The blocks that end with the column whatever their direction, from the whole selector list of that rule.
const titled = css => /^[^()]*:has\(>\s?(:is\([^()]*\))\)/.exec(insetRules(css).at(-1)?.[0])?.[1];

for (const [name, css] of Object.entries({ canvas: layout, live: LIVE_CSS, site: site.css })) {
  test(name + ' keeps the measured subheading and quote outside the title inset', () => {
    const selector = titled(css);
    ok(selector);
    const cell = type => name === 'canvas' ? canvas.querySelector(`[data-block-id="kind-${type}"]`).firstElementChild
      : (name === 'site' ? page : document).querySelector(`[data-block="kind-${type}"]`);
    ok(cell('action').matches(selector));
    for (const kind of ['paragraph', 'eyebrow', 'list', 'steps']) equal(cell(kind).matches(selector), false, kind);
    const capped = />\s?(:is\(p,\[dir\]\):not\(\[data-slot\]\))\s?\{\s?max-inline-size:\s?var\(--agility-column\)/
      .exec(css)?.[1];
    ok(capped);
    for (const kind of ['paragraph', 'heading']) ok(cell(kind).matches(capped));
    equal(cell('eyebrow').matches(capped), false, 'eyebrows have tracking and a separate measured cap');
    const tracked = cell('eyebrow').getAttribute('style');
    const column = tracked.slice(tracked.indexOf('--agility-column:'));
    equal(resolve(column, 0.5942383, true), 74, 'Iowan Old Style Bold uppercase at 0.08em tracking');
    ok(QUOTE.includes('justify-items: center'));
    for (const kind of ['heading', 'quote', 'pullquote']) {
      const root = cell(kind);
      equal(root.matches(selector), false, kind + ' capped at body size');
      const heading = kind === 'heading';
      const node = heading ? root : root.querySelector('p');
      const style = node.getAttribute('style');
      if (heading) ok(!style.includes('text-wrap: balance'));
      const face = heading ? 'bold' : 'italic';
      for (const { font, name } of faces.filter(f => f.style === face)) {
        const ch = resolve(style, font.zero / font.em, false);
        const { typical, max } = reference(font, ordinary, false)(ch);
        ok(typical >= 60 && typical <= 75 && max <= 80, [name, kind, typical, max].join(' '));
      }
    }
  });
}

test('the paper covers the whole live viewport even when the article ends early', () => {
  ok(LIVE_CSS.includes(`:is(html, body):has([data-article]) { background: ${PAPER}; }`));
});

test('ordinary paragraphs use one body column, including the walk, phone and newly inserted copy', () => {
  const section = startPage();
  const paragraphs = readerDocuments().flatMap(s => s.blocks)
    .filter(b => b.type === 'paragraph' && b.text?.length > 80);
  section.blocks.push(...paragraphs, { id: 'dense', type: 'paragraph', text: 'il'.repeat(81) });
  const live = new JSDOM(renderLive({ section }, 'wide')).window.document;
  const grid = live.createElement('div');
  renderCanvas(grid, section, 'wide', { selected: [], lifted: null, showTypeNames: false });
  const regular = faces.filter(f => f.style === 'regular');
  for (const id of ['p1', ...paragraphs.map(p => p.id), 'dense']) {
    const p = live.querySelector(`[data-block="${id}"]`);
    const style = p.getAttribute('style') ?? '';
    equal(grid.querySelector(`[data-block-id="${id}"] p`).getAttribute('style') ?? '', style);
    if (id === 'dense') ok(style.includes('max-inline-size: 25ch'));
    else if (id === 'p1') equal(style, '', 'inherits the regular column');
    else {
      ok(style.includes('max-inline-size: var(--agility-column,'), id);
      for (const { font } of regular) {
        const zero = font.zero / font.em;
        equal(resolve(style, zero, false), resolve(measuredStyle(ordinary), zero, false));
      }
    }
  }
});

test('a nested paragraph keeps the body measure while preceding labels use plain text widths', () => {
  const text = 'p '.repeat(80) + 'p';
  const { section } = matrix(text);
  const doc = new JSDOM(renderLive({ section }, 'wide')).window.document;
  const body = measureWidth(text, 'body'), plain = measureWidth(text);
  ok(body && plain && body !== plain);
  for (const name of ['columns', 'expandable', 'steps', 'tabs', 'paragraph']) {
    const block = doc.querySelector(`[data-block="kind-${name}"]`);
    const runs = [block, ...block.querySelectorAll('*')].filter(node => !node.childElementCount);
    equal(runs.at(-1).style.maxInlineSize, body, name);
    for (const node of runs.slice(0, -1)) equal(node.style.maxInlineSize, plain, name);
  }
});

test('the title takes its inset from the regular body font on every surface', () => {
  for (const [css, rules] of [[layout, EDITOR_RULES], [LIVE_CSS, readerRules('main[data-live]')],
    [site.css, readerRules('[data-agility-page]')]]) {
    deepEqual(insetRules(css), rules, 'no other block is placed by the inset');
    const selector = titled(css);
    ok(selector);
    ok(document.createElement('h1').matches(selector), 'H1 must use the body inset before its font doubles');
    ok(!document.createElement('p').matches(selector));
  }
});

test('a quote inherits the normal block gap and only spaces its attribution internally', () => {
  const quote = document.querySelector('[data-block="kind-quote"]');
  equal(quote.style.margin, '0px');
  equal(quote.style.paddingBlock, '');
  equal(quote.querySelector('p').style.margin, '0px');
  ok(quote.style.gap);
});

test('an article splits its gap across neighbouring canvas blocks, including the two borders', () => {
  const grid = document.createElement('div');
  const section = startPage();
  renderCanvas(grid, section, 'wide', { selected: [], lifted: null, fitContent: true });
  equal(grid.style.getPropertyValue('--block-pad'), 'calc(var(--agility-gap) / 2 - 1px)');
  ok(layout.includes('padding:var(--block-pad,var(--agility-gap-m))'));
  renderCanvas(grid, section, 'compact', { selected: [], lifted: null, fitContent: true });
  equal(grid.style.getPropertyValue('--block-pad'), 'calc(var(--agility-gap) / 2 - 1px)');
  const { p1, img } = section.layout.frames.compact.places;
  p1.area[3] = 8;
  renderCanvas(grid, section, 'compact', { selected: [], lifted: null, fitContent: true });
  equal(grid.style.getPropertyValue('--block-pad'), 'calc(var(--agility-gap) / 2 - 1px)',
    'a narrower paragraph stays in the article column');
  p1.area = [3, 1, 6, 5];
  img.area = [3, 5, 12, 9];
  renderCanvas(grid, section, 'compact', { selected: [], lifted: null, fitContent: true });
  equal(grid.style.getPropertyValue('--block-pad'), 'calc(var(--agility-gap) / 2 - 1px)',
    'a secondary frame cannot change the page mode');
  const wide = section.layout.frames.wide.places;
  wide.p1.area = [4, 5, 7, 13];
  wide.img.area = [4, 13, 7, 21];
  for (const frame of ['wide', 'compact']) {
    renderCanvas(grid, section, frame, { selected: [], lifted: null, fitContent: true });
    equal(grid.style.getPropertyValue('--block-pad'), 'calc(var(--agility-gap) / 2 - 1px)',
      'two blocks side by side keep the page’s gaps on ' + frame);
  }
});

test('/live and the site page give a quote one more gap above and below, in an article or not', () => {
  const air = /^(.*)\[data-slot=agility-block\]:has\(> blockquote\) \{ padding-block: var\(--agility-gap-m\); \}$/m;
  for (const [css, scope] of [[LIVE_CSS, 'main[data-live] '], [site.css, '[data-agility-page] ']]) {
    equal(air.exec(css)?.[1], scope, 'no [data-article] in the scope: a plain grid keeps the air too');
  }
  for (const doc of [document, page]) ok(doc.querySelector('[data-slot=agility-block] > blockquote'));
});
