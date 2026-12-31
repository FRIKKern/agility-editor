// Count actual graphemes by Range position across the registered kinds and four surfaces. Exercise cap
// removal on narrow passages. The desktop median applies to the fixed prose fixture, not arbitrary labels.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { previewWidth, renderers, resize, show } from '../test-support/published-reader.mjs';
import { kinds, matrix, measureKinds, narrow, ordinary } from '../test-support/type-matrix.mjs';
import { readerDocuments } from '../test-support/reader-documents.mjs';
import { UNSHOWN } from '../src/canvas/figure.js';
import { WIDTHS } from '../feel/checks/type.mjs';

const digits = '1i'.repeat(160);
const samples = [
  { label: 'prose', text: ordinary }, { label: 'slim', text: narrow },
  { label: 'digits', text: digits }, { label: 'digits-large', text: digits, root: 32 },
  { label: 'modifiers', text: 'ˡⁱ'.repeat(41) },
  { label: 'inset', text: ordinary, inset: true },
  { label: 'inset-large', text: ordinary, inset: true, root: 32 },
];

for (const { label, text, root = 16, inset } of samples) {
  test('TYPE-1 measures every registered kind on all readers and canvas: ' + label, async (t) => {
    await checkMatrix(t, label, text, root, inset);
  });
}

async function checkMatrix(t, label, text, root, inset) {
  const tab = await journeyTab(t);
  deepEqual(renderers, ['/live', 'standalone', 'site', 'canvas']);
  const issues = [];
  const { section, expected } = matrix(text);
  if (inset) section.variant = 'inset';
  const live = new Map();
  for (const renderer of renderers) {
    await show(tab, renderer, section, root, 1440);
    for (const width of WIDTHS.toReversed()) {
      await resize(tab, width);
      if (renderer === 'canvas') await previewWidth(tab, width);
      if (inset && width === 320 && root === 32 && (renderer === 'canvas' || renderer === '/live')) {
        const room = await tab.evaluate(`(() => {
          const grid = document.querySelector('[data-section="matrix"]');
          const style = getComputedStyle(grid);
          return [style.gridTemplateColumns.split(' ').length, grid.firstElementChild.getBoundingClientRect().width,
            style.columnGap];
        })()`);
        t.diagnostic(renderer + ' inset at 320, 200%: ' + room);
        if (renderer === 'canvas') equal(room[2], '16px', 'resolved gap for pointer geometry');
        if (room[0] !== 8 || Math.abs(room[1] - 248) > 1) issues.push(renderer + ' inset: ' + room);
      }
      const read = `(${measureKinds})(window,${JSON.stringify(text)},${JSON.stringify(kinds)})`;
      const data = await tab.evaluate(read);
      deepEqual(Object.keys(data), kinds);
      if (renderer === '/live') live.set(width, data);
      // Prove every narrow run would fail if its width correction were lost. Restore the same DOM.
      const bypass = width === 1440 && text === narrow && await tab.evaluate(`(() => {
        const nodes = [...document.querySelectorAll('[data-section="matrix"] [style]')];
        const saved = nodes.map(node => node.getAttribute('style'));
        try {
          for (const node of nodes) node.style.removeProperty('max-inline-size');
          return ${read};
        } finally {
          nodes.forEach((node, i) => node.setAttribute('style', saved[i]));
        }
      })()`);
      for (const type of kinds) {
        const where = [renderer, width, label, type].join(' ');
        equal(data[type].length, expected[type], where + ' missing text');
        for (const [i, { median, longest, box, tag }] of data[type].entries()) {
          const at = where + ' ' + tag + i;
          const delta = renderer === 'canvas'
            ? Math.max(...box.map((value, j) => Math.abs(value - live.get(width)[type][i].box[j]))) : 0;
          if (bypass) ok(bypass[type][i].longest > 80, at + ' insensitive to bypass');
          if (width === 1440) t.diagnostic(`${at}: ${median}/${longest} Δ${delta}`);
          ok(box.every(Number.isFinite) && box[2] > 0 && box[3] > 0, at);
          if (!(longest > 0 && longest <= 80)) issues.push(at + ': longest ' + longest);
          if (width >= 1280 && root === 16 && text === ordinary && !(median >= 60 && median <= 75)) {
            issues.push(at + ': median ' + median);
          }
          if (!(delta <= 1)) issues.push(at + ': Δ' + delta + ' ' + box + ' vs ' + live.get(width)[type][i].box);
        }
      }
    }
  }
  deepEqual(issues, []);
}

test('TYPE-1 caps a 16px gap at 248px / 16 columns in a narrow inset grid', async (t) => {
  const tab = await journeyTab(t), { section } = matrix('Welcome');
  section.variant = 'inset';
  section.blocks = section.blocks.filter(b => b.type === 'paragraph');
  section.layout.frames.compact.cols = 16;
  for (const name of ['/live', 'canvas']) {
    await show(tab, name, section, 32, 320);
    if (name === 'canvas') await previewWidth(tab, 320);
    const [width, tracks, gap] = await tab.evaluate(`(() => {
      const grid = document.querySelector('[data-section="matrix"]');
      const css = getComputedStyle(grid);
      return [grid.firstElementChild.getBoundingClientRect().width,
        css.gridTemplateColumns.split(' ').map(parseFloat), css.columnGap];
    })()`);
    equal(width, 248);
    equal(tracks.length, 16);
    ok(Math.abs((width - tracks.reduce((a, b) => a + b)) / 15 - 15.5) < 0.01, name);
    if (name === 'canvas') equal(gap, '15.5px');
  }
});

for (const root of [16, 32]) {
  test('TYPE-1 uses the drawn preview width in a 1440px editor at ' + root + 'px text', async (t) => {
    const tab = await journeyTab(t), guide = readerDocuments()[3];
    guide.blocks[0].heading = 'Welcome';
    const read = `(() => {
      const nodes = [...document.querySelectorAll('main [data-section] :is(h1,h2,h3,h4,p)')];
      const range = document.createRange();
      range.selectNodeContents(nodes[0]);
      return [nodes.map(n => parseFloat(getComputedStyle(n).fontSize)), nodes[0].getBoundingClientRect().width,
        range.toString(), range.getClientRects().length];
    })()`;
    const widths = [375, 430, 768, 1280, 1440], live = new Map();
    await show(tab, '/live', guide, root, 375);
    for (const width of widths) {
      await resize(tab, width);
      live.set(width, await tab.evaluate(read));
    }
    const [sizes, space, text, lines] = live.get(375);
    ok(Math.abs(sizes[0] - (root === 16 ? 32 : 55.78125)) < 0.01);
    deepEqual([space, text, lines], [root === 16 ? 311 : 300, 'Welcome', 1]);
    await show(tab, 'canvas', guide, root, 1440);
    for (const width of widths) {
      await previewWidth(tab, width);
      equal(await tab.evaluate('innerWidth'), 1440);
      const drawn = await tab.evaluate(read);
      t.diagnostic(width + ' preview in 1440px editor: ' + drawn);
      deepEqual(drawn, live.get(width), 'at ' + width + 'px');
    }
  });
}

// A missing address displays the authored alt. A refused address displays it below the reader
// warning. The editor keeps its own actionable warning in that case.
for (const missing of [false, true]) {
  const source = missing ? 'absent' : 'refused';
  test('TYPE-1 measures visible alt text with source ' + source, async (t) => {
    const tab = await journeyTab(t);
    const types = missing ? ['figure', 'image'] : ['figure', 'image', 'gallery'];
    const { section } = matrix(narrow);
    const picture = missing ? { alt: narrow } : { alt: narrow, src: 'data:text/plain,refused' };
    section.blocks = types.map((type) => ({ type, id: 'kind-' + type,
      ...type === 'gallery' ? { items: [picture] } : picture }));
    const issues = [];
    // Reader projection omits unfinished images. The editor shows their authored description.
    for (const renderer of missing ? ['canvas'] : renderers) {
      await show(tab, renderer, section, 16, 1440);
      if (renderer === 'canvas') await previewWidth(tab, 1440);
      const read = `(${measureKinds})(window,${JSON.stringify(narrow)},${JSON.stringify(types)})`;
      const data = await tab.evaluate(read);
      for (const type of types) {
        const at = [renderer, source, type].join(' ');
        if (!missing && renderer === 'canvas') {
          const slot = `[data-block-id="kind-${type}"] [data-slot="agility-refused-image"]`;
          ok(await tab.evaluate(`document.querySelector('${slot}')?.textContent.includes('Image URL')`), at);
          continue;
        }
        const longest = data[type].map((run) => run.longest);
        t.diagnostic(at + ': ' + longest);
        if (longest.length !== 1 || !(longest[0] > 0 && longest[0] <= 80)) issues.push(at + ': ' + longest);
      }
    }
    deepEqual(issues, []);
  });
}

// Generated content has no Range. Lay out the failed image's actual ::after style and alt
// in a probe at the same width. Require the full description to fit in the failed image.
test('TYPE-1 measures unloaded figure and gallery descriptions', async (t) => {
  const tab = await journeyTab(t), { section } = matrix(narrow);
  const picture = { src: '/type-1-missing.png', alt: narrow };
  section.blocks = [{ type: 'figure', id: 'single', ...picture },
    { type: 'gallery', id: 'group', items: [picture] }];
  for (const renderer of renderers) {
    await show(tab, renderer, section, 16, 1440);
    if (renderer === 'canvas') {
      equal(await tab.evaluate('document.querySelectorAll("[data-slot=agility-unloaded-image]").length'), 2);
      continue;
    }
    for (const width of [1440, 390]) {
      await resize(tab, width);
      const result = await tab.evaluate(`(async () => {
        const images = [...document.querySelectorAll('[data-section="matrix"] img:not([aria-hidden])')];
        await Promise.all(images.map(image => image.decode().catch(() => {})));
        return images.map(image => {
          const css = getComputedStyle(image, '::after'), rect = image.getBoundingClientRect();
          const probe = document.createElement('div');
          for (const name of ['font', 'line-height', 'white-space', 'overflow-wrap', 'display', 'grid-template-columns',
            'padding', 'border', 'box-sizing', 'max-inline-size', 'letter-spacing']) {
            probe.style.setProperty(name, css.getPropertyValue(name));
          }
          Object.assign(probe.style, { position: 'absolute', width: rect.width + 'px', visibility: 'hidden' });
          const message = ${JSON.stringify(UNSHOWN + '\n')} + image.alt;
          const text = probe.appendChild(document.createTextNode(message));
          document.body.append(probe);
          const counts = new Map(), range = document.createRange();
          const clusters = new Intl.Segmenter('und', { granularity: 'grapheme' });
          for (const { index, segment } of clusters.segment(message)) {
            range.setStart(text, index);
            range.setEnd(text, index + segment.length);
            const top = range.getBoundingClientRect().top;
            counts.set(top, (counts.get(top) ?? 0) + 1);
          }
          const longest = Math.max(...counts.values());
          const height = probe.getBoundingClientRect().height;
          probe.remove();
          return { failed: image.complete && image.naturalWidth === 0, longest, height, room: rect.height,
            painted: parseFloat(css.fontSize) >= 16 && css.backgroundColor !== 'rgba(0, 0, 0, 0)',
            words: css.content.includes('attr(alt)') || css.content.includes(image.alt) };
        });
      })()`);
      equal(result.length, 2);
      for (const row of result) {
        const at = renderer + ' ' + width + ': ' + JSON.stringify(row);
        t.diagnostic(at);
        ok(row.failed && row.words && row.painted && row.height <= row.room + 0.5, at);
        ok(row.longest > 0 && row.longest <= 80, at);
      }
    }
  }
});
