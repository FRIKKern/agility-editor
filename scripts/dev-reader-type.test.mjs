// Five widths with the actual token substitutions and the 36px plant, then every eighth pixel in between.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { fluidType, LEVELS, PROBES, WIDTHS } from '../feel/checks/type.mjs';
import laws from '../feel/laws.json' with { type: 'json' };
import plant from '../feel/plants/TYPE-1.json' with { type: 'json' };
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { previewWidth, resize, show } from '../test-support/published-reader.mjs';
import { readerDocuments } from '../test-support/reader-documents.mjs';
import { stressReadings } from '../test-support/reader-stress.mjs';
import { measureType } from '../test-support/type-scale.mjs';
import { findChrome } from './lib/chrome.mjs';

const measure = `(${measureType})(window, ${JSON.stringify(LEVELS)}, ${JSON.stringify(PROBES)}, ${plant.fixed_h1_px})`;

async function sweep(tab) {
  const read = `[innerWidth, ...Array.from(document.querySelectorAll('main [data-section] :is(p,h1,h2,h3,h4)'),
    el => parseFloat(getComputedStyle(el).fontSize))]`;
  let previous;
  for (let width = 320; width <= 1440; width += 8) {
    await resize(tab, width);
    const [seen, ...sizes] = await tab.evaluate(read);
    equal(seen, width);
    ok(sizes.length >= 5 && sizes.every((n) => n >= 16));
    if (previous) {
      equal(sizes.length, previous.length);
      ok(sizes.every((n, i) => n >= previous[i]), 'size decreased at ' + width);
    }
    previous = sizes;
  }
}

for (const name of ['canvas', '/live']) {
  test('TYPE-1 on ' + name, { timeout: 240000 }, async (t) => {
    ok(findChrome(), 'TYPE-1 requires Chrome');
    const law = laws.find(({ id }) => id === 'TYPE-1');
    equal(law.check, 'fluid-type');
    deepEqual(law.threshold, {
      violations: 0, named_skin_tokens: ['body', 'h1', 'h2', 'h3', 'h4'], widths_px: WIDTHS, non_decreasing: true,
      min_growth_percent: { h1: 10, h2: 10 }, min_step: 1.1, min_body_px: 16, max_line_characters: 80,
      stress_at_200_percent: 'STRESS-1',
    });
    deepEqual(LEVELS, ['body', 'h4', 'h3', 'h2', 'h1']);
    const tab = await journeyTab(t);
    const readings = await stressReadings(t, tab, 32, name);
    const guide = readerDocuments()[3], rows = [];
    const ids = guide.blocks.map((block) => block.id);
    for (const font of [16, 32]) {
      await show(tab, name, guide, font, 320);
      for (const [i, width] of WIDTHS.entries()) {
        await resize(tab, width);
        if (name === 'canvas') await previewWidth(tab, width);
        const row = await tab.evaluate(measure);
        deepEqual([row.width, row.scroll, row.root], [width, width, font]);
        deepEqual(row.boxes.map(([id]) => id), ids);
        deepEqual(row.headingCount, [1, 1, 2, 1]);
        ok(row.sizes.every((px) => px >= font));
        for (let j = 1; j < LEVELS.length; j++) {
          ok(row.sizes[j] * 10 >= row.sizes[j - 1] * 11, [name, width, font, LEVELS[j], row.sizes].join(' '));
        }
        ok(row.longest > 0 && row.longest <= 80);
        if (font === 16) rows.push(row);
        else rows[i].large = row;
        if (width === 390) await saveEvidence(tab, 'type-' + name.replace('/', '') + '-' + font);
      }
      if (font === 16) await sweep(tab);
    }
    deepEqual(fluidType({ rows, readings }), []);
    const planted = rows.map((row) => ({ ...row, sizes: row.planted }));
    deepEqual(fluidType({ rows: planted, readings }), [plant.expect]);
    t.diagnostic(`${name} 320–1440: ${rows[0].sizes} → ${rows.at(-1).sizes}. Plant: ${plant.expect}`);
  });
}
