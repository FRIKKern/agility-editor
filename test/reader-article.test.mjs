// Replay the ordinary matrix runs with the outer article column included. Painted lines belong to browser CI.
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LIVE_CSS, renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { QUOTE } from '../src/canvas/prose.js';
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

for (const [name, css] of Object.entries({ canvas: layout, live: LIVE_CSS, site: site.css })) {
  test(name + ' centers the heading and quote at their own measure outside the action inset', () => {
    const selector = /:has\(> (.*)\) \{\s*padding-inline:\s*var\(--inset\)/.exec(css)?.[1];
    ok(selector);
    const cell = type => name === 'canvas' ? canvas.querySelector(`[data-block-id="kind-${type}"]`).firstElementChild
      : (name === 'site' ? page : document).querySelector(`[data-block="kind-${type}"]`);
    ok(cell('action').matches(selector));
    for (const kind of ['paragraph', 'eyebrow', 'list', 'steps']) equal(cell(kind).matches(selector), false, kind);
    const center = /> :is\((.+)\) \{\s*margin-inline:\s*auto;\s*max-inline-size:\s*var\(--agility-column\)/;
    const centered = center.exec(css)?.[1];
    ok(centered);
    for (const kind of ['paragraph', 'heading']) ok(cell(kind).matches(centered));
    equal(cell('eyebrow').matches(centered), false, 'eyebrows have tracking and a separate measured cap');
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
