// Check the two published renderers as well as the draft reader. Use the dev server's own asset
// origin for the BarkUI links, and the exact markup and CSS returned by each public renderer.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { assetDocument, barkuiBaseCss } from '../scripts/lib/barkui-serve.mjs';
import { renderLiveCss, renderLiveHtml } from '../scripts/lib/live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createM1Page } from '../src/model/m1-page.js';
import { readingOrder } from '../src/model/place.js';
import { readerDocuments } from './reader-documents.mjs';
import { longestLine } from './reader-type-measure.mjs';

async function draw(tab, html) {
  const { send, evaluate } = tab;
  await send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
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

export async function publishedHeadings(t, tab) {
  const empty = createM1Page();
  empty.title = 'Field notes';
  empty.blocks = [];
  for (const frame of Object.values(empty.layout.frames)) frame.places = {};
  const guide = readerDocuments().at(-1);
  const page = renderPageShape({ id: 'home', draft: false, rev: 'r1', updatedAt: null,
    sections: [guide, empty], fields: [], readingOrder: readingOrder(guide) });
  equal(page.status, 200);
  await draw(tab, assetDocument(page.html, { css: page.css }));
  const sizes = await tab.evaluate(`(() => {
    const site = document.querySelector('[data-agility-page]');
    const headings = [...site.querySelectorAll('h1,h2,h3,h4')];
    const read = () => headings.map(el => parseFloat(getComputedStyle(el).fontSize));
    const before = read();
    [43,37,29,23].forEach((px,i) => site.style.setProperty('--agility-type-h' + (i+1), px + 'px'));
    return [site.querySelector('[data-live-empty] h2').textContent, before, read()];
  })()`);
  t.diagnostic('published headings ' + JSON.stringify(sizes));
  deepEqual(sizes, ['Field notes', [40, 30, 24, 18, 30, 30], [43, 37, 29, 23, 37, 37]]);
}

export async function publishedMeasure(t, tab) {
  // An unplaced paragraph spans the full grid. Its words would fill a single long desktop line.
  const walk = readerDocuments().find((section) => section.id === 'walk');
  const html = renderLiveHtml(walk, { cssHrefs: barkuiBaseCss })
    .replace('</head>', `<style>${renderLiveCss(walk)}</style></head>`);
  await draw(tab, html);
  const [columns, count, longest] = await tab.evaluate(`(() => {
    const p = document.querySelector('main [data-section] > p[data-block="invitation"]');
    const css = getComputedStyle(p);
    return [[css.gridColumnStart, css.gridColumnEnd], p.textContent.length, (${longestLine})(window, p)];
  })()`);
  deepEqual(columns, ['1', '25']);
  ok(count > 160);
  t.diagnostic('standalone 1440px, ' + count + ' characters, longest line ' + longest);
  ok(longest > 0 && longest <= 80, 'standalone longest line: ' + longest);
}
