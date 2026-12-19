// TYPE-1 (docs/COVERAGE.md P6). Prediction: every BarkUI skin keeps the reader's rem scale on all four
// documents. At 200% text, headings grow with the canvas between body size and their level's full size.
// Measure the words on the served pages. Expectations are independent of the CSS builders in src/canvas/.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
const tokens = readFileSync(new URL('../node_modules/@barkpark/barkui/tokens.css', import.meta.url), 'utf8');
const skins = [...new Set(Array.from(tokens.matchAll(/\[data-skin="([\w-]+)"\]/g), (m) => m[1]))];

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
async function measure(view, skin) {
  const { document, innerWidth, NodeFilter } = view;
  const root = document.documentElement;
  root.dataset.skin = skin;
  const body = view.getComputedStyle(document.body);
  const family = body.fontFamily;
  await document.fonts.ready;
  const runs = [];
  for (const canvas of document.querySelectorAll('[data-live] [data-slot=agility-canvas]')) {
    const css = view.getComputedStyle(canvas);
    const room = canvas.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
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
        sameFamily: style.fontFamily === family });
    }
  }
  return {
    width: innerWidth, dark: view.matchMedia('(prefers-color-scheme: dark)').matches,
    root: parseFloat(view.getComputedStyle(root).fontSize), body: parseFloat(body.fontSize), family,
    primary: body.getPropertyValue('--bark-base-primary').trim(),
    token: body.getPropertyValue('--ui-font-sans').trim(), ground: body.backgroundColor, runs,
  };
}

// The existing scale: lead.js (Hero and fluid headings), prose.js (metrics) and BarkUI base (body and small).
// The heading container is the canvas content box, not the viewport or the heading's own grid cell.
function expected({ id, tag, room }, root, continuation) {
  if (['h1', 'head', 'plots', 'p-title', 'p-specs', 'soon-title'].includes(id)) {
    const sub = id === 'plots' || id === 'p-specs';
    equal(tag, sub ? 'h2' : 'h1', id);
    const full = root * (sub ? 1.5 : id === 'head' ? 2.5 : 2);
    ok(room > 0, id);
    return root === 16 ? full : Math.min(full, Math.max(root, room * 0.15));
  }
  if (id === 'intro') return root * 1.25;
  if (id === 'read') return root * 1.125;
  if (!continuation && ['m1', 'm2', 'm3'].includes(id)) return root * 2;
  if (continuation && id === 'quote') return root * 0.8125;
  return root;
}

function checkRuns(runs, ids, root, label) {
  ok(runs.length, label + ': no text measured');
  deepEqual(runs.map(({ id }) => id), ids.split(' '), label);
  for (const [index, run] of runs.entries()) {
    const { id, size, line, sameFamily } = run;
    const want = expected(run, root, runs[index - 1]?.id === id);
    const at = label + ' ' + id;
    ok(sameFamily, at + ': not the skin font');
    ok(Math.abs(size - want) < 0.01, at + ': ' + size + 'px, expected ' + want + 'px');
    if (run.tag === 'p') ok(Math.abs(line - want * 1.5) < 0.01, at + ': line height ' + line);
  }
}

test('TYPE-1 refuses missing measurements', () => {
  throws(() => checkRuns([], '', 16, 'empty'), /no text measured/);
});

async function navigate(tab, url, root) {
  await tab.send('Page.setFontSizes', { fontSizes: { standard: root, fixed: root * 13 / 16 } });
  equal((await tab.send('Page.navigate', { url })).errorText, undefined);
  const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
  for (let i = 0; i < 300; i++) {
    if (await tab.evaluate(ready).catch(() => false)) return;
    await pause(50);
  }
  throw new Error('TYPE-1: reader page did not load');
}

test('TYPE-1 on the M1 page, Allotment Letter, Lumen Desk Lamp and Coming soon', { timeout: 240000 }, async (t) => {
  ok(findChrome(), 'TYPE-1 requires Chrome');
  const pages = corpus();
  deepEqual(pages.map(({ name }) => name), ['starter', 'letter', 'product', 'site']);
  deepEqual(skins, ['neutral', 'evergreen', 'charple', 'ember', 'fjord', 'iris']);
  const tab = await journeyTab(t);
  const { origin } = new URL(tab.server.url);
  await tab.send('Page.enable');
  for (const { name, section, path, ids } of pages) {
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
        const grounds = new Map();
        for (const scheme of SCHEMES) {
          await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
          const primaries = new Set();
          for (const skin of skins) {
            const label = [name, root, width, scheme, skin].join(' ');
            const row = await tab.evaluate(`(${measure})(window, ${JSON.stringify(skin)})`);
            deepEqual([row.width, row.root, row.body, row.dark], [width, root, root, scheme === 'dark'], label);
            ok(row.primary, label + ': skin tokens loaded');
            primaries.add(row.primary);
            ok(row.token, label + ': BarkUI sans token');
            equal(row.family, row.token, label + ': BarkUI sans');
            if (scheme === 'light') grounds.set(skin, row.ground);
            else ok(grounds.get(skin) !== row.ground, label + ': light and dark look identical');
            checkRuns(row.runs, ids, root, label);
            count += row.runs.length;
            if (skin !== 'neutral') continue;
            if (root === 32 && scheme === 'light') sizes.push(row.runs.find((r) => r.tag === 'h1').size);
            if (width === 390) await saveEvidence(tab, 'type-' + label.replaceAll(' ', '-'));
          }
          equal(primaries.size, skins.length, name + ': distinct BarkUI skins applied');
        }
      }
    }
    ok(sizes[0] < sizes[1] && sizes[1] < sizes[2] && sizes[2] < sizes.at(-1), name + ': ' + sizes);
    equal(count, 144 * ids.split(' ').length, name);
    t.diagnostic(`${name}: ${count} runs, 200% h1 at ${WIDTHS} px: ${sizes}`);
  }
});
