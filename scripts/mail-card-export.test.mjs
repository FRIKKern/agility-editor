// Read the actual exported cells with no editor stylesheet. The hosted callout walk also measures the painted
// result. Here the concrete fallbacks and both schemes can be checked without a browser.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { contrastRatio } from '../judge/lib/colour.mjs';
import { createMailPreviewPanel } from '../src/chrome/mail-preview-panel.js';
import { cardPage, exportedCards, papers, plainColours } from '../test-support/mail-card-export.mjs';
import { validateMailHtml } from '../src/ops/mail-render.js';
import { mailCardTokens, output } from './mail-card-tokens.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the exported neutral card swatches follow the pinned BarkUI package', () => {
  equal(readFileSync(output, 'utf8'), mailCardTokens());
});

function contrast(fill, ink, paper) {
  ok(contrastRatio(fill, paper) >= 1.08, `tint ${fill} on ${paper}`);
  ok(contrastRatio(ink, fill) >= 7, `text ${ink} on ${fill}`);
}

function pair(element, property) {
  const style = element.getAttribute('style');
  const values = style.split(' ' + property + ': ').slice(1).map(v => v.split(';')[0]);
  const schemes = values[1].match(/^light-dark\((#[\da-f]{6}), (#[\da-f]{6})\)$/);
  ok(schemes);
  equal(values[0], schemes[1], 'the plain fallback is the matched daylight swatch');
  return schemes.slice(1);
}

function cards(html) {
  const { document } = new JSDOM(html).window;
  const table = document.querySelector('body > table');
  const paper = pair(table, 'background-color');
  const cells = [...table.querySelectorAll('td[data-block-type=callout]')];
  deepEqual(cells.map(c => c.dataset.blockId), ['note', 'stat']);
  for (const cell of cells) {
    const style = cell.getAttribute('style');
    ok(!style.includes('var('), 'no external token in the cell');
    const light = style.match(/background-color: (#[\da-f]{6}); color: (#[\da-f]{6});/);
    ok(light, 'inline fallback for clients that drop light-dark()');
    contrast(light[1], light[2], paper[0]);
    const fill = style.match(/background-color: light-dark\((#[\da-f]{6}), (#[\da-f]{6})\);/);
    const ink = style.match(/ color: light-dark\((#[\da-f]{6}), (#[\da-f]{6})\);/);
    ok(fill && ink, 'both schemes in the checked table');
    deepEqual([fill[1], ink[1]], light.slice(1));
    contrast(fill[2], ink[2], paper[1]);
  }
  return document;
}

test('Export email HTML, View HTML source and the sandbox use the same self-contained cards', () => {
  const { document } = new JSDOM('').window;
  let html = '';
  const panel = createMailPreviewPanel(document, { onExportHtml: result => { html = result.html; } });
  document.body.append(panel.element);
  try {
    panel.sync({ section: cardPage() });
    const slot = panel.element.querySelector('[aria-label="Export email HTML"] [data-slot=button]');
    ok(slot instanceof document.defaultView.HTMLElement);
    /** @type {HTMLElement} */ (slot).click();
    ok(html && validateMailHtml(html).ok);
    equal(panel.element.querySelector('pre').textContent, html);
    ok(panel.element.querySelector('iframe').srcdoc.includes(html));
    cards(html);
  } finally {
    panel.destroy();
  }
});

// jsdom does not select a dark scheme. Resolve the exported rules that actually match each element.
function darkPaint(document) {
  const rules = [...document.styleSheets[0].cssRules];
  const root = rules.find(rule => rule.selectorText === ':root').style;
  const dark = rules.find(rule => rule.media?.mediaText === '(prefers-color-scheme: dark)');
  return element => {
    /** @type {Record<string, string>} */ const paint = {};
    for (const { selectorText, style } of dark.cssRules) {
      if (!element.matches(selectorText)) continue;
      for (const name of ['background-color', 'color']) {
        equal(style.getPropertyPriority(name), 'important', name + ' must override the inline fallback');
        const value = style.getPropertyValue(name).trim();
        match(value, /^var\(--[\w-]+\)$/);
        paint[name] = root.getPropertyValue(value.slice(4, -1)).trim();
        ok(paint[name], 'missing token for ' + value);
      }
    }
    return paint;
  };
}

for (const shade of [10, 16, 41]) {
  test(`standalone cards keep AAA text and a visible tint on the article table (shade ${shade})`, () => {
    const document = cards(exportedCards(shade));
    const paint = darkPaint(document);
    const table = document.querySelector('body > table');
    const surface = paint(table);
    deepEqual(surface, paint(document.body));
    equal(surface['background-color'], '#' + shade.toString(16).padStart(2, '0').repeat(3));
    equal(surface.color, '#f0f0f0');
    for (const cell of table.querySelectorAll('td[data-block-type=callout]')) {
      const card = paint(cell);
      contrast(card['background-color'], card.color, surface['background-color']);
    }
  });
}

function credits(table) {
  const caption = table.querySelector('img + p');
  const attribution = table.querySelector('td[data-block-type=quote] > p + p');
  equal(caption.textContent, 'A study in simple shapes.');
  equal(attribution.textContent, '— Editor');
  return [caption, attribution];
}

test('without the theme rule the inline paper, text and both credits keep AAA contrast in either scheme', () => {
  const { document } = new JSDOM(exportedCards(10)).window;
  const table = document.querySelector('body > table');
  const paper = pair(table, 'background-color');
  deepEqual(pair(document.body, 'background-color'), paper);
  const ink = pair(table, 'color');
  for (const credit of credits(table)) {
    const muted = pair(credit, 'color');
    for (const i of [0, 1]) {
      const text = contrastRatio(ink[i], paper[i]), quiet = contrastRatio(muted[i], paper[i]);
      ok(text > quiet && quiet >= 7, `body ${text}, credit ${quiet} on ${paper[i]}`);
    }
  }
});

for (const shade of papers) {
  for (const plain of [false, true]) {
    const mode = plain ? 'plain fallback' : 'light-dark()';
    test(`dark media rule keeps caption and attribution readable on ${shade} paper with ${mode}`, () => {
      const html = exportedCards(shade);
      const { document } = new JSDOM(plain ? plainColours(html) : html).window;
      const table = document.querySelector('body > table');
      const paint = darkPaint(document);
      const paper = paint(table)['background-color'];
      equal(paper, shade === 'light' ? '#fdfcfb' : '#' + shade.toString(16).padStart(2, '0').repeat(3));
      for (const credit of credits(table)) {
        const style = credit.getAttribute('style');
        equal(style.includes('light-dark('), !plain);
        const inline = plain ? style.match(/ color: (#[\da-f]{6});/)[1] : pair(credit, 'color')[1];
        const ink = paint(credit).color ?? inline;
        ok(contrastRatio(ink, paper) >= 7, `${credit.textContent} uses ${ink} on ${paper}`);
        equal(ink, paint(table).color);
      }
    });
  }
}
