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
// Supplement the exhaustive ASCII matrix with a deterministic sample across scripts,
// modifier letters, phonetics, punctuation, superscripts, subscripts and astral letters.
const modifiers = 'ˡⁱ'.repeat(41);
const unicode = new Set(['ˡⁱ', 'ˡ', 'ⁱ', '˝', 'ˡ˝', 'i\u0301', 'i\u0301l', 'a\u0308',
  '👩‍💻', '🇳🇴', '\u1680', 'あ', '𝄞', '한', '⽊', 'क', '𐐀']);
for (const [from, to] of [[0xa0, 0x2ff], [0x370, 0x52f], [0x1d00, 0x1fff], [0x2000, 0x218f],
  [0x2190, 0x2bff], [0x2c60, 0x2c7f], [0xa640, 0xa69f], [0xa720, 0xa7ff], [0xab30, 0xab6f],
  [0xfb00, 0xfb06], [0x1d400, 0x1d7ff]]) {
  for (let i = from; i <= to; i++) {
    const glyph = String.fromCodePoint(i);
    if (/[\p{L}\p{N}\p{P}\p{S}\p{Zs}]/u.test(glyph)) unicode.add(glyph);
  }
}
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
const unicodeSamples = [...unicode].map((sample) => {
  const text = sample.repeat(82 / [...segmenter.segment(sample)].length);
  return [text, measuredStyle(text)];
});
const repetitions = 160;
const samples = pairs.map((pair) => [pair, measuredStyle(pair.repeat(repetitions))]);

// This function is serialized into Chrome. Use the live paragraph's own font, shaping and wrap rules.
/** @param {Window & typeof globalThis} view */
function sweep(view, samples, repeat, font) {
  const doc = view.document, range = doc.createRange();
  const p = /** @type {HTMLParagraphElement} */ (doc.querySelector('[data-block="kind-paragraph"]'));
  if (font) p.style.setProperty('font-family', font, 'important');
  const css = view.getComputedStyle(p);
  const result = { size: parseFloat(css.fontSize), family: css.fontFamily,
    total: 0, modifiers: 0, max: 0, worst: '', over: 0, overflow: [] };
  const clusters = new Intl.Segmenter('und', { granularity: 'grapheme' });
  const lines = (node) => {
    // Every character of the ASCII sweep is a single UTF-16 unit. For the Unicode
    // sweep, take a Range over each whole grapheme, including combining marks.
    if (repeat === 1 && node !== p.firstChild) {
      const counts = new Map();
      for (const { index, segment } of clusters.segment(node.data)) {
        range.setStart(node, index);
        range.setEnd(node, index + segment.length);
        const y = range.getBoundingClientRect().top;
        counts.set(y, (counts.get(y) ?? 0) + 1);
      }
      const lengths = [...counts.values()];
      if (lengths.reduce((a, b) => a + b, 0) !== 82) throw new Error('unexpected grapheme count');
      return lengths;
    }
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
    if (repeat === 1 && start === 0) {
      const example = /** @type {HTMLElement} */ (nodes[0].cloneNode(true));
      example.id = 'modifier-example';
      p.after(example);
    }
    for (const [i, block] of nodes.entries()) {
      const pair = batch[i][0];
      const count = Math.max(0, ...lines(block.firstChild));
      if (pair === '  ') {
        if (count || block.offsetHeight) throw new Error('ordinary spaces did not collapse');
      } else if (!count || !block.offsetHeight) throw new Error('missing pair: ' + pair);
      if (repeat === 1 && !start && !i) result.modifiers = count;
      if (count > result.max) { result.max = count; result.worst = pair.slice(0, 4); }
      if (count > 80) {
        result.over++;
        // A family can fall back per glyph. Keep the worst example alive for the platform font report.
        if (result.overflow.length < 50) result.overflow.push([pair.slice(0, 4), count]);
        if (count === result.max) {
          doc.getElementById('overflow-example')?.remove();
          const example = /** @type {HTMLElement} */ (block.cloneNode(true));
          example.id = 'overflow-example';
          p.after(example);
        }
      }
      result.total++;
    }
  }
  host.remove();
  return { ...result, median: full[Math.floor(full.length / 2)], longest: Math.max(...prose) };
}

// CDP reports the fonts that supplied the glyphs, including missing-family and missing-glyph fallback.
async function painted(tab, selector) {
  const { root } = await tab.send('DOM.getDocument');
  const { nodeId } = await tab.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await tab.send('CSS.getPlatformFontsForNode', { nodeId });
  ok(fonts.length && fonts.every((font) => font.glyphCount > 0));
  return fonts.map((font) => font.familyName + ' × ' + font.glyphCount);
}

test('TYPE-1 sweeps ASCII and narrow space pairs and Unicode graphemes', { timeout: 120000 }, async (t) => {
  equal(new Set(pairs).size, 98 ** 2);
  const tab = await journeyTab(t), { section } = matrix(ordinary);
  section.blocks = section.blocks.filter((block) => block.type === 'paragraph');
  ok(unicode.size >= 6000);
  equal(unicodeSamples[0][0], modifiers);
  const failures = [];
  await tab.send('DOM.enable');
  await tab.send('CSS.enable');
  for (const size of [16, 32]) {
    for (const font of ['', 'Verdana']) {
      await show(tab, '/live', section, size, 1440);
      for (const [runs, repeat] of [[samples, repetitions], [unicodeSamples, 1]]) {
        const data = JSON.stringify(runs);
        const row = await tab.evaluate(`(${sweep})(window, ${data}, ${repeat}, '${font}')`);
        t.diagnostic(JSON.stringify(row));
        if (row.over) {
          const fonts = await painted(tab, '#overflow-example');
          t.diagnostic(`Worst overflow ${JSON.stringify(row.worst)} painted by ${fonts}`);
        }
        equal(row.total, repeat === 1 ? unicode.size : pairs.length);
        equal(row.size, size);
        if (font) ok(row.family.includes(font), 'requested CSS family');
        ok(row.max > 0 && row.longest > 0);
        if (repeat === 1) {
          const body = await painted(tab, '[data-block="kind-paragraph"]');
          const modifiers = await painted(tab, '#modifier-example');
          t.diagnostic(`${size}px requested ${font || 'system UI'}, painted prose ${body}, ˡⁱ ${modifiers}`);
          ok(row.modifiers > 0);
        }
        if (row.over || row.max > 80 || row.longest > 80 || !(row.median >= 60 && row.median <= 75)) {
          failures.push(row);
        }
      }
    }
  }
  deepEqual(failures, []);
});
