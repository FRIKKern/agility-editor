// TYPE-1 on saved drafts, served by /live on the actual neutral skin. The predictions are in
// feel/type.test.mjs. The browser runner is discovered by the same hosted node --test shards as STRESS-1.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { fluidType as grade, LEVELS, PROBES, WIDTHS } from '../feel/checks/type.mjs';
import laws from '../feel/laws.json' with { type: 'json' };
import plant from '../feel/plants/TYPE-1.json' with { type: 'json' };
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { checkLines, measureGuide, publishedType, standaloneZoom } from '../test-support/published-type.mjs';
import { stressReadings } from '../test-support/reader-stress.mjs';
import { readerDocuments } from '../test-support/reader-documents.mjs';
import { longestLine, measureReader } from '../test-support/reader-type-measure.mjs';
import { findChrome } from './lib/chrome.mjs';

const law = laws.find(({ id }) => id === 'TYPE-1');
const measure = `(${measureReader})(window,
  ${JSON.stringify(LEVELS)}, ${JSON.stringify(PROBES)}, ${plant.fixed_h1_px}, ${longestLine})`;

async function open(tab, url, root) {
  await tab.send('Page.setFontSizes', { fontSizes: { standard: root, fixed: root * 13 / 16 } });
  equal((await tab.send('Page.navigate', { url })).errorText, undefined);
  const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
  for (let i = 0; i < 300; i++) {
    if (await tab.evaluate(ready).catch(() => false)) return;
    await pause(50);
  }
  throw new Error('TYPE-1: reader did not load');
}

const resize = (tab, width) => tab.send('Emulation.setDeviceMetricsOverride',
  { width, height: 900, deviceScaleFactor: 1, mobile: false });

// The product guide has a complete outline. Sample every integer window width as well as the five law widths.
async function sweep(tab) {
  const read = `[innerWidth, ...Array.from(document.querySelectorAll('body,p,h1,h2,h3,h4'),
    el => parseFloat(getComputedStyle(el).fontSize))]`;
  let previous;
  for (let width = 320; width <= 1440; width++) {
    await resize(tab, width);
    const [seen, ...sizes] = await tab.evaluate(read);
    equal(seen, width);
    ok(sizes.length >= 5 && sizes.every((n) => n > 0));
    if (previous) {
      equal(sizes.length, previous.length);
      ok(sizes.every((n, i) => n >= previous[i]), 'size decreased at ' + width);
    }
    previous = sizes;
  }
}

async function capture(t, tab, section, scheme) {
  const { origin } = new URL(tab.server.url);
  const put = await fetch(origin + '/api/draft', { method: 'PUT', body: JSON.stringify({ section }) });
  equal(put.status, 200);
  const draft = await put.json();
  deepEqual(draft.section, section);
  const url = origin + '/live?rev=' + encodeURIComponent(draft.rev);
  equal((await fetch(url)).headers.get('etag'), '"' + draft.rev + '"');
  const ids = section.blocks.map((b) => b.id);
  const outline = section.blocks.filter((b) => b.type === 'heading').map((b) => [b.id, 'h' + b.level, b.heading]);
  ok(outline.length && ids.length);
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  const rows = [];
  for (const root of [16, 32]) {
    await open(tab, url + '&text=' + root, root);
    for (const [i, width] of WIDTHS.entries()) {
      const where = [section.id, scheme, root, width].join('-');
      await resize(tab, width);
      const row = await tab.evaluate(measure);
      if (root === 16 && section.id === 'measure') await checkLines(t, tab, '/live', section, width);
      deepEqual([row.width, row.root, row.body, row.dark, row.skin], [width, root, root, scheme === 'dark', 'neutral'],
        where);
      deepEqual(row.ids, ids, where);
      deepEqual(row.boxes.map(([id]) => id), ids, where);
      equal(row.scroll, width, where);
      deepEqual(row.headings, outline, where);
      ok(row.longest > 0 && row.longest <= 80, where + ' line length: ' + row.longest);
      for (const [id, , , w, h, cw, ch] of row.boxes) {
        if (cw > w || ch > h) t.diagnostic(`${where} ${id}: content ${cw}×${ch}, box ${w}×${h}`);
      }
      if (root === 16) rows.push(row);
      else rows[i].large = row;
      if (width === 390) await saveEvidence(tab, 'type-' + where);
    }
    if (root === 16 && section.id === 'barkphone') await sweep(tab);
  }
  t.diagnostic(`${section.id} ${scheme}: ${ids.length} blocks, longest lines ${rows.map((r) => r.longest)}`);
  return rows;
}

// Check every instance against the same five sizes. Only the guide carries the entire outline. Never
// insert dummy headings into the other pages or treat a missing level across the corpus as a pass.
function scale(documents, which) {
  const sizes = new Map();
  function add(name, size) {
    if (sizes.has(name)) equal(size, sizes.get(name), name + ' inconsistent across documents');
    sizes.set(name, size);
  }
  for (const row of documents) {
    const run = row[which];
    add('body', run.body);
    add('body', run.main);
    ok(run.prose.length > 0);
    for (const [id, size] of run.prose) add('body', id === 'intro' ? size / 1.25 : size);
    row.headings.forEach(([, tag], i) => add(tag, run.headings[i]));
  }
  equal(sizes.size, LEVELS.length);
  return LEVELS.map((name) => sizes.get(name));
}

test('TYPE-1 on /live: M1, newsletter, Sunday walk and BarkPhone', { timeout: 240000 }, async (t) => {
  ok(findChrome(), 'TYPE-1 requires Chrome');
  equal(law.check, 'fluid-type');
  deepEqual(WIDTHS, [320, 390, 768, 1280, 1440]);
  deepEqual(LEVELS, ['body', 'h4', 'h3', 'h2', 'h1']);
  deepEqual(law.threshold, {
    violations: 0, named_skin_tokens: ['body', 'h1', 'h2', 'h3', 'h4'], widths_px: WIDTHS, non_decreasing: true,
    min_growth_percent: { h1: 10, h2: 10 }, min_step: 1.1, min_body_px: 16, max_line_characters: 80,
    stress_at_200_percent: 'STRESS-1',
  });
  const pages = readerDocuments();
  deepEqual(pages.map((p) => p.id), ['s1', 'letter', 'walk', 'barkphone']);
  const tab = await journeyTab(t);
  await tab.send('Page.enable');
  await t.test('standalone 200% text plus 2× zoom keeps all eight tracks', (child) => standaloneZoom(child, tab));
  for (const scheme of ['light', 'dark']) {
    const corpus = [];
    for (const page of pages) corpus.push(await capture(t, tab, page, scheme));
    const rows = WIDTHS.map((width, i) => {
      const documents = corpus.map((readings) => readings[i]);
      const sizes = scale(documents, 'sizes'), probes = scale(documents, 'changed');
      const planted = scale(documents, 'planted');
      t.diagnostic(`${scheme} ${width}: ${LEVELS} = ${sizes}`);
      return { width, sizes, probes, planted };
    });
    const readings = await stressReadings(t, tab, 32);
    for (const page of corpus) {
      const measured = rows.map((row, i) => ({ ...row, longest: page[i].longest, large: page[i].large }));
      deepEqual(grade({ rows: measured, readings }), []);
      const broken = measured.map((row) => ({ ...row, sizes: row.planted }));
      deepEqual(grade({ rows: broken, readings }), [plant.expect]);
    }
    t.diagnostic(scheme + ' plant caught: ' + plant.expect);
    for (const name of ['standalone', 'site']) {
      await t.test(name + ' STRESS-1 at 200% ' + scheme, async (child) => {
        const published = await stressReadings(child, tab, 32, name);
        deepEqual(published.map((r) => r.id), ['s1', 'letter']);
      });
    }
    if (scheme === 'light') {
      for (const name of ['standalone', 'site']) {
        await t.test(name + ' scale, tokens and line lengths', (child) => publishedType(child, tab, name, rows, sweep));
      }
      await t.test('/live narrow letters', async (child) => {
        const narrow = await capture(child, tab, measureGuide(), scheme);
        equal(narrow.length, WIDTHS.length);
      });
    }
  }
});
