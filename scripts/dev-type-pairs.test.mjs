// Measure every ordered pair in the live reader. Batch DOM writes, then find each painted
// line's end by binary search so the sweep needs only a few Range reads per line.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { measuredStyle } from '../src/canvas/reader-type.js';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { show } from '../test-support/published-reader.mjs';
import { matrix, ordinary } from '../test-support/type-matrix.mjs';

const alphabet = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32))
  .concat(['\u2009', '\u200a', '\u202f']);
const pairs = alphabet.flatMap((a) => alphabet.map((b) => a + b));
const repetitions = 160;
const samples = pairs.map((pair) => [pair, measuredStyle(pair.repeat(repetitions))]);

// This function is serialized into Chrome. Use the live paragraph's own font, shaping and wrap rules.
/** @param {Window & typeof globalThis} view */
function sweep(view, samples, repeat, font) {
  const doc = view.document, range = doc.createRange();
  const p = /** @type {HTMLParagraphElement} */ (doc.querySelector('[data-block="kind-paragraph"]'));
  if (font) p.style.setProperty('font-family', font, 'important');
  const css = view.getComputedStyle(p);
  const result = { size: parseFloat(css.fontSize), family: css.fontFamily, total: 0, max: 0, worst: '', over: 0 };
  const lines = (node) => {
    const text = node.data, lengths = [];
    // A line can discard a normal space at a wrap. Locate the non-space glyphs on
    // either side instead, counting internal spaces and all non-collapsing spaces.
    const top = (i) => {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      return range.getBoundingClientRect().top;
    };
    for (let first = 0; first < text.length;) {
      if (text[first] === ' ') { first++; continue; }
      const y = top(first);
      let lo = first, hi = text.length;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (top(text[mid] === ' ' ? mid - 1 : mid) === y) lo = mid;
        else hi = mid;
      }
      lengths.push(lo - first + (text[lo] === ' ' ? 0 : 1));
      first = hi;
    }
    return lengths;
  };
  const prose = lines(p.firstChild);
  const full = prose.slice(0, -1).sort((a, b) => a - b);
  const host = doc.createElement('div');
  p.after(host);
  for (let start = 0; start < samples.length; start += 192) {
    const batch = samples.slice(start, start + 192);
    const nodes = batch.map(([pair, style]) => {
      const block = /** @type {HTMLParagraphElement} */ (p.cloneNode(false));
      block.removeAttribute('data-block');
      block.style.cssText = style;
      if (font) block.style.setProperty('font-family', font, 'important');
      block.textContent = pair.repeat(repeat);
      return block;
    });
    host.replaceChildren(...nodes);
    for (const [i, block] of nodes.entries()) {
      const pair = batch[i][0];
      const count = Math.max(0, ...lines(block.firstChild));
      if (pair === '  ') {
        if (count || block.offsetHeight) throw new Error('ordinary spaces did not collapse');
      } else if (!count || !block.offsetHeight) throw new Error('missing pair: ' + pair);
      if (count > result.max) { result.max = count; result.worst = pair; }
      if (count > 80) result.over++;
      result.total++;
    }
  }
  host.remove();
  return { ...result, median: full[Math.floor(full.length / 2)], longest: Math.max(...prose) };
}

test('TYPE-1 sweeps printable ASCII and narrow space pairs at both reader sizes', { timeout: 120000 }, async (t) => {
  equal(new Set(pairs).size, 98 ** 2);
  const tab = await journeyTab(t), { section } = matrix(ordinary);
  section.blocks = section.blocks.filter((block) => block.type === 'paragraph');
  const failures = [];
  for (const size of [16, 32]) {
    for (const font of ['', 'Verdana']) {
      await show(tab, '/live', section, size, 1440);
      const row = await tab.evaluate(`(${sweep})(window, ${JSON.stringify(samples)}, ${repetitions}, '${font}')`);
      t.diagnostic(JSON.stringify(row));
      equal(row.total, pairs.length);
      equal(row.size, size);
      if (font) ok(row.family.includes(font));
      ok(row.max > 0 && row.longest > 0);
      if (row.over || row.max > 80 || row.longest > 80 || !(row.median >= 60 && row.median <= 75)) failures.push(row);
    }
  }
  deepEqual(failures, []);
});
