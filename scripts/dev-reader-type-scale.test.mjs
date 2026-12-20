// Regression test for the served reader's fluid type scale and large-text heading clamp.
// At 200% text, headings grow with the canvas between level-specific floors and their full sizes.
// Measure the words on the served pages. Expectations are independent of the CSS builders in src/canvas/.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { productBlocks } from '../test-support/heading-anchor-page.mjs';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { richLetterSection } from '../test-support/rich-letter-page.mjs';
import { findChrome } from './lib/chrome.mjs';
import { START_IMAGE, startPage } from './lib/start-page.mjs';

const WIDTHS = [320, 390, 480, 768, 1280, 1440];
const SCHEMES = ['light', 'dark'];
const ROOTS = [16, 32];

// One entry per visible run, in reading order. Include captions, nested lists, figures on metric cards
// and the small attribution. The letter's unfinished link and uncaptioned logo have no reader text.
function corpus() {
  const letter = richLetterSection();
  for (const block of letter.blocks) if (block.type === 'image') block.src = START_IMAGE;
  // The same long product page and automatic placement as openProduct.
  const product = startPage();
  product.blocks = productBlocks();
  for (const frame of Object.values(product.layout.frames)) frame.places = {};
  return [
    { name: 'starter', section: startPage(), ids: 'h1 p1 img a1' },
    { name: 'letter', section: letter, ids: 'head intro read also pic plots items items items items items tasks tasks '
      + 'm1 m1 m2 m2 m3 m3 note note quote quote specs past top' },
    { name: 'product', section: product, ids: 'p-title p-intro p-see p-more-1 p-more-2 p-more-3 p-specs p-list '
      + 'p-more-4 p-more-5 p-more-6' },
    { name: 'site', path: '/site/coming-soon', ids: 'site-name soon-title site-note' },
  ];
}

// Serialized for DevTools. Read the element that actually paints each text node, including inline children.
/** @param {Window & typeof globalThis} view */
async function measure(view) {
  const { document, innerWidth, NodeFilter } = view;
  const root = document.documentElement;
  const body = view.getComputedStyle(document.body);
  const family = body.fontFamily;
  await document.fonts.ready;
  const runs = [];
  for (const canvas of document.querySelectorAll('[data-live] [data-slot=agility-canvas]')) {
    const css = view.getComputedStyle(canvas);
    // At 390px the enlarged grid has fractional gutters. clientWidth rounds before we apply cqi.
    const room = canvas.getBoundingClientRect().width - parseFloat(css.borderLeftWidth)
      - parseFloat(css.borderRightWidth) - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const walker = document.createTreeWalker(canvas, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (!text.textContent.trim()) continue;
      const node = text.parentElement;
      const id = node.closest('[data-slot=agility-block]').querySelector('[data-block]').getAttribute('data-block');
      const style = view.getComputedStyle(node);
      const range = document.createRange();
      range.selectNodeContents(text);
      const { width, height } = range.getBoundingClientRect();
      if (!width || !height || !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) {
        throw new Error(id + ': invisible text');
      }
      runs.push({ id, tag: node.localName, room, size: parseFloat(style.fontSize), line: parseFloat(style.lineHeight),
        family: style.fontFamily });
    }
  }
  return {
    width: innerWidth, dark: view.matchMedia('(prefers-color-scheme: dark)').matches,
    root: parseFloat(view.getComputedStyle(root).fontSize), body: parseFloat(body.fontSize), family,
    skin: root.dataset.skin,
    token: body.getPropertyValue('--ui-font-sans').trim(), ground: body.backgroundColor, runs,
    paper: view.getComputedStyle(root).backgroundColor,
  };
}

// Pin the expected CSS pixels independently of the skin and its CSS. Columns follow WIDTHS above.
// At double text these are ceilings. The heading can still step down to fit its canvas.
const FULL = {
  16: { h1: [32, 32, 32.8, 35.68, 40, 40], h2: [24, 24.4375, 25, 26.8, 30, 30] },
  32: { h1: [64, 64, 64, 64, 68.8, 70.4], h2: [48, 48, 48, 48.8, 52, 53] },
};

// The heading container is the canvas content box, not the viewport or the heading's own grid cell.
function expected({ id, tag, room }, root, continuation, width, article) {
  if (['h1', 'head', 'plots', 'p-title', 'p-specs', 'soon-title'].includes(id)) {
    const sub = id === 'plots' || id === 'p-specs';
    equal(tag, sub ? 'h2' : 'h1', id);
    const full = FULL[root][tag][WIDTHS.indexOf(width)];
    ok(room > 0, id);
    if (root === 16) return full;
    const fitted = sub ? Math.max(44.16, room * 0.15) : Math.max(48.64, room * 0.17);
    return Math.min(full, fitted);
  }
  const body = article && root === 16 && width >= 1280 ? 20 : root;
  if (article && tag === 'figcaption') return body * 0.85;
  if (id === 'intro') return body * 1.25;
  if (id === 'read') return root * 1.125;
  if (!continuation && ['m1', 'm2', 'm3'].includes(id)) return root * 2;
  if (id === 'quote') return continuation ? root * 0.8125 : body * 1.5;
  return body;
}

function checkRuns(runs, ids, root, label, width, article = false, sans = '') {
  ok(runs.length, label + ': no text measured');
  deepEqual(runs.map(({ id }) => id), ids.split(' '), label);
  for (const [index, run] of runs.entries()) {
    const { id, size, line, family } = run;
    const want = expected(run, root, runs[index - 1]?.id === id, width, article);
    const at = label + ' ' + id;
    const stack = 'Iowan Old Style, Charter, Georgia, Noto Serif, Liberation Serif, Times New Roman, serif';
    if (article) equal(family.replaceAll('"', ''), stack, at);
    else equal(family, sans, at);
    ok(Math.abs(size - want) < 0.01, at + ': ' + size + 'px, expected ' + want + 'px');
    const leading = id === 'quote' ? 1.3 : article && id !== 'intro' ? 1.65 : 1.5;
    if (run.tag === 'p') ok(Math.abs(line - want * leading) < 0.01, at + ': line height ' + line);
  }
}

test('the reader type scale check refuses missing measurements', () => {
  throws(() => checkRuns([], '', 16, 'empty', 320), /no text measured/);
});

async function navigate(tab, url, root) {
  await tab.send('Page.setFontSizes', { fontSizes: { standard: root, fixed: root * 13 / 16 } });
  equal((await tab.send('Page.navigate', { url })).errorText, undefined);
  const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
  for (let i = 0; i < 300; i++) {
    if (await tab.evaluate(ready).catch(() => false)) return;
    await pause(50);
  }
  throw new Error('reader page did not load');
}

test('the served reader keeps its fluid type scale and large-text heading clamp', { timeout: 240000 }, async (t) => {
  ok(findChrome(), 'reader type scale test requires Chrome');
  const pages = corpus();
  deepEqual(pages.map(({ name }) => name), ['starter', 'letter', 'product', 'site']);
  const tab = await journeyTab(t);
  const { origin } = new URL(tab.server.url);
  await tab.send('Page.enable');
  for (const { name, section, path, ids } of pages) {
    const article = name === 'starter' || name === 'product';
    let route = path;
    if (section) {
      const saved = await fetch(origin + '/api/draft', { method: 'PUT', body: JSON.stringify({ section }) });
      equal(saved.status, 200, name);
      const { rev } = await saved.json();
      route = '/live?rev=' + encodeURIComponent(rev);
    }
    const sizes = [];
    let count = 0;
    for (const root of ROOTS) {
      await navigate(tab, origin + route + (path ? '?' : '&') + 'text=' + root, root);
      for (const width of WIDTHS) {
        await tab.send('Emulation.setDeviceMetricsOverride', {
          width, height: 900, deviceScaleFactor: 1, mobile: false,
        });
        let lightGround;
        for (const scheme of SCHEMES) {
          await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
          const label = [name, root, width, scheme].join(' ');
          const row = await tab.evaluate(`(${measure})(window)`);
          equal(row.skin, 'neutral', label + ': served skin');
          const body = article && root === 16 && width >= 1280 ? 20 : root;
          deepEqual([row.width, row.root, row.body, row.dark], [width, root, body, scheme === 'dark'], label);
          ok(row.token, label + ': BarkUI sans token');
          equal(row.family, row.token, label + ': BarkUI sans');
          if (article) equal(row.paper, row.ground, label + ': same paper below a short article');
          if (scheme === 'light') lightGround = row.ground;
          else ok(lightGround !== row.ground, label + ': light and dark look identical');
          checkRuns(row.runs, ids, root, label, width, article, row.family);
          count += row.runs.length;
          if (root === 32 && scheme === 'light') sizes.push(row.runs.find((r) => r.tag === 'h1').size);
          if (width === 390) await saveEvidence(tab, 'type-' + label.replaceAll(' ', '-'));
        }
      }
    }
    ok(sizes[0] < sizes[1] && sizes[1] < sizes[2] && sizes[2] < sizes.at(-1), name + ': ' + sizes);
    equal(count, 24 * ids.split(' ').length, name);
    t.diagnostic(`${name}: ${count} runs, 200% h1 at ${WIDTHS} px: ${sizes}`);
  }
});
