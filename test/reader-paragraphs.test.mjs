import { equal, ok, doesNotMatch } from 'node:assert/strict';
import { test } from 'node:test';
import { measureWidth, measuredStyle } from '../src/canvas/reader-type.js';
import { paragraphs, samples } from '../test-support/type-paragraphs.mjs';

const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });

test('ordinary paragraphs fit a reading column and exclude every shaped 81-grapheme span', () => {
  const covered = new Set();
  equal(samples.length, 10);
  for (const [lang, name, count, cap, max, minima] of samples) {
    const text = paragraphs[lang];
    const label = lang + ' ' + name;
    const clusters = Array.from(segmenter.segment(text), s => s.segment);
    equal(clusters.length, count, label);
    equal(measureWidth(clusters.slice(0, 80).join('')), '', label);
    equal(measureWidth(text), cap + 'ch', label);
    doesNotMatch(measuredStyle(text), /spacing|font-family/, label);
    const width = parseFloat(measureWidth(text)) * 1000 * 1456 / 2048;
    equal(minima.length, 52, label);
    const longest = 30 + minima.findLastIndex(units => units <= width);
    equal(longest, max, label);
    ok(count > 80 && longest >= 30 && longest <= 80 && width < minima[51], label);
    const mixed = parseFloat(measureWidth(text + 'il'.repeat(100) + text));
    ok(mixed > 0 && mixed <= Math.min(cap, 25), label);
    covered.add(lang);
  }
  equal(covered.size, 5);
});

test('Indic bases have a floor below the narrowest repeated letter in each Noto Sans face', () => {
  const samples = [['ই', 530], ['ਤ', 542], ['ર', 445], ['ଌ', 594], ['ர', 640],
    ['క', 522], ['ಕ', 574], ['ട', 563], ['ද', 556]];
  for (const [letter, advance] of samples) {
    const cap = parseFloat(measureWidth(letter.repeat(81)));
    ok(cap >= 30 && cap * 1456 / 2048 < 81 * advance / 1000, letter);
  }
});

test('narrow forms and combining marks cannot borrow the width of wider letters', () => {
  for (const [base, mark, minimum] of [['ל', 'ָ', 0.46], ['י', 'ִ', 0.247], ['ا', 'َ', 0.238],
    ['र', 'ि', 0.401], ['เ', '', 0.295]]) {
    const cap = measureWidth(base.repeat(81));
    equal(measureWidth((base + mark).repeat(81)), cap);
    ok(parseFloat(cap) * 1456 / 2048 < 81 * minimum, base);
  }
});
