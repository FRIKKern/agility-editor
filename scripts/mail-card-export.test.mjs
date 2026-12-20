// Read the actual exported cells with no editor stylesheet. The hosted callout walk also measures the painted
// result. Here the concrete fallbacks and both schemes can be checked without a browser.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { contrastRatio } from '../judge/lib/colour.mjs';
import { createMailPreviewPanel } from '../src/chrome/mail-preview-panel.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { createM1Page } from '../src/model/m1-page.js';
import { cardPage, exportedCards } from '../test-support/mail-card-export.mjs';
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

function cards(html) {
  const { document } = new JSDOM(html).window;
  const cells = [...document.querySelectorAll('td[data-block-type=callout]')];
  deepEqual(cells.map(c => c.dataset.blockId), ['note', 'stat']);
  for (const cell of cells) {
    const style = cell.getAttribute('style');
    ok(!style.includes('var('), 'no external token in the cell');
    const light = style.match(/background-color: (#[\da-f]{6}); color: (#[\da-f]{6});/);
    ok(light, 'inline fallback for clients that drop light-dark()');
    contrast(light[1], light[2], '#fdfcfb');
    const fill = style.match(/background-color: light-dark\((#[\da-f]{6}), (#[\da-f]{6})\);/);
    const ink = style.match(/ color: light-dark\((#[\da-f]{6}), (#[\da-f]{6})\);/);
    ok(fill && ink, 'both schemes in the checked table');
    deepEqual([fill[1], ink[1]], light.slice(1));
    contrast(fill[2], ink[2], '#121212');
  }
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

for (const shade of [16, 41]) {
  test(`standalone cards keep AAA text and a visible tint on light and dark paper (${shade})`, () => {
    const html = exportedCards(shade);
    cards(html);
    const css = new JSDOM(html).window.document.querySelector('style').textContent;
    const props = new Map([...css.matchAll(/(--[\w-]+): (#[\da-f]{6});/g)].map(m => [m[1], m[2]]));
    for (const [, key] of css.matchAll(/var\((--[\w-]+)\)/g)) ok(props.has(key), 'undefined ' + key);
    const dark = css.split('@media (prefers-color-scheme: dark)')[1];
    match(dark, /body \{ .*background-color: var\(--bark-mail-paper\)/);
    const rule = dark.match(/td\[data-block-type=callout\] \{ ([^}]+) \}/);
    ok(rule);
    const paint = new Map([...rule[1].matchAll(/([\w-]+): var\((--[\w-]+)\) !important;/g)]
      .map(m => [m[1], props.get(m[2])]));
    contrast(paint.get('background-color'), paint.get('color'), props.get('--bark-mail-paper'));
  });
}

test('the article paper, text and caption keep AAA contrast with and without scheme support', () => {
  const { email } = buildSurfaceExport(createM1Page(), {
    emailTheme: { ink: [242, 242, 242], paper: [10, 10, 10] },
  });
  ok(email.html);
  const { document } = new JSDOM(email.html).window;
  const pair = (element, property) => {
    const style = element.getAttribute('style');
    const values = style.split(' ' + property + ': ').slice(1).map(v => v.split(';')[0]);
    const schemes = values[1].match(/^light-dark\((#[\da-f]{6}), (#[\da-f]{6})\)$/);
    ok(schemes);
    equal(values[0], schemes[1], 'the plain fallback is the matched daylight swatch');
    return schemes.slice(1);
  };
  const paper = pair(document.body, 'background-color');
  deepEqual(pair(document.querySelector('table'), 'background-color'), paper);
  const ink = pair(document.querySelector('table'), 'color');
  const caption = pair(document.querySelector('img + p'), 'color');
  for (const i of [0, 1]) {
    const text = contrastRatio(ink[i], paper[i]), quiet = contrastRatio(caption[i], paper[i]);
    ok(text > quiet && quiet >= 7, `body ${text}, caption ${quiet} on ${paper[i]}`);
  }
});
