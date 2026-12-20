import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../../src/canvas/grid.js';
import { importFluidSection } from '../../src/ops/import-fe.js';
import { renderLive } from './dev-live-page.mjs';
import { importGrid } from './fluid-sections.mjs';
import { renderLiveCss, renderLiveHtml } from './live-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const source = {
  id: 'intro', gapToken: 'token:gap.s',
  blocks: [{ id: 'text', type: 'paragraph', text: 'First paragraph',
    wide: { rowStart: 2, colStart: 3, rowEnd: 4, colEnd: 23 },
    compact: { rowStart: 1, colStart: 1, rowEnd: 3, colEnd: 9 } }],
};
const inset = () => importFluidSection({ ...source, bgWidth: 'inset' });

test('the Fluid registry adapter forwards background width independently of section height', () => {
  const layout = { desktop: { area: [1, 2, 3, 26], z: 1 }, mobile: { area: [1, 2, 3, 10], z: 1 } };
  const blocks = [{ id: 'one', type: 'button', label: 'Go', layout }];
  for (const height of ['custom', 'medium']) {
    const section = importGrid({ id: 's', blocks, bgWidth: 'inset', height }, false, null);
    assert.equal(section.variant, 'inset');
    assert.deepEqual(section.layout.frames.wide.places.one.area, [1, 1, 3, 25]);
    assert.deepEqual(section.layout.frames.compact.places.one.area, [1, 1, 3, 9]);
  }
});

const state = { selected: [], lifted: null };
const css = readFileSync(new URL('../../src/chrome/layout.css', import.meta.url), 'utf8');

function editor(t) {
  const { window } = new JSDOM('<bp-agility><div data-slot="agility-canvas"></div></bp-agility>');
  t.after(() => window.close());
  return window.document.querySelector('div');
}

function reader(t, html, stylesheet = '') {
  const { window } = new JSDOM(html);
  t.after(() => window.close());
  const doc = window.document;
  if (stylesheet) {
    const style = doc.createElement('style');
    style.textContent = stylesheet;
    doc.head.append(style);
  }
  return window.getComputedStyle(doc.querySelector('[data-section]'));
}

test('canvas, /live and the published grid agree on inset padding and placements at both frame widths', (t) => {
  const canvas = editor(t), section = inset();
  assert.match(css, /--agility-gap-l: calc\(var\(--agility-unit\)\*6\)/);
  for (const frame of /** @type {const} */ (['wide', 'compact'])) {
    assert.ok(renderCanvas(canvas, section, frame, state));
    const html = renderLive({ section }, frame, []);
    const published = renderLiveCss(section, { frame });
    const live = reader(t, html), page = reader(t, renderLiveHtml(section), published);
    assert.equal(canvas.style.getPropertyValue('--agility-inset'), 'var(--agility-gap-l)');
    for (const style of [live, page]) {
      assert.equal(style.paddingInline, canvas.style.getPropertyValue('--agility-inset'));
      assert.equal(style.getPropertyValue('--agility-cols'), canvas.dataset.cols);
      assert.equal(style.getPropertyValue('--agility-gap'), canvas.style.getPropertyValue('--agility-gap'));
    }
    const lines = canvas.firstElementChild.dataset.area.split(',');
    assert.ok(html.includes('grid-area:' + lines.join('/')));
    assert.ok(published.includes('grid-area: ' + lines.join(' / ')));
    for (const output of [html, published])
      assert.match(output, /--agility-gap-l: calc\(var\(--agility-unit\) \* 6\)/);
  }
  for (const output of [renderLive({ section }, null, []), renderLiveCss(section)]) {
    const [shared, ...queries] = output.split('@container page');
    assert.ok(shared.includes('padding-inline: ' + canvas.style.getPropertyValue('--agility-inset')));
    assert.equal(queries.length, 2);
  }
});

test('empty readers keep the inset and a reused canvas clears it without changing its viewport', (t) => {
  const canvas = editor(t);
  canvas.style.inlineSize = '375px';
  const section = importFluidSection({ id: 'empty', items: [], variant: 'inset' }, { allowEmpty: true });
  const html = renderLive({ section }, null, []);
  assert.match(html, /data-live-empty>/);
  assert.equal(reader(t, html).paddingInline, 'var(--agility-gap-l)');
  const wide = importFluidSection({ ...source, variant: 'wide' }), implicit = importFluidSection(source);
  for (const next of [wide, implicit, null, { ...section, layout: { ...section.layout, frames: {} } }]) {
    renderCanvas(canvas, section, 'compact', state);
    assert.equal(canvas.style.getPropertyValue('--agility-inset'), 'var(--agility-gap-l)');
    renderCanvas(canvas, next, 'compact', state);
    assert.equal(canvas.style.getPropertyValue('--agility-inset'), '');
    assert.equal(canvas.style.inlineSize, '375px');
  }
  for (const page of [wide, implicit]) {
    assert.equal(reader(t, renderLive({ section: page }, 'compact', [])).paddingInline, '');
    assert.equal(reader(t, renderLiveHtml(page), renderLiveCss(page, { frame: 'compact' })).paddingInline, '');
  }
  assert.equal(renderLive({ section: implicit }, null, []), renderLive({ section: wide }, null, []));
  assert.equal(renderLiveCss(implicit), renderLiveCss(wide));
});
