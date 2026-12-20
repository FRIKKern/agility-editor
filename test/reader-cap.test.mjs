// Replay font-file advances independently of the production estimates. Cover all printable pairs,
// Unicode floor witnesses and dense runs. The raw-file command also checks the complete Unicode set.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { measuredStyle } from '../src/canvas/reader-type.js';
import { labels, verify } from '../test-support/type-law.mjs';
import { replay } from '../test-support/type-metrics.mjs';
import { length } from '../test-support/type-proof.mjs';
import { browserTexts, unicodeTexts } from '../test-support/type-samples.mjs';
import { units } from '../test-support/type-units.mjs';

test('the browser sweep omits only the two zero-advance tone mark runs', () => {
  const omitted = ['\uA720'.repeat(82), '\uA721'.repeat(82)];
  deepEqual(browserTexts, unicodeTexts.filter(text => !omitted.includes(text)));
  equal(unicodeTexts.length - browserTexts.length, 2);
});

test('TYPE-1 holds in all 50 face/style cases including 451,200 positioned printable pairs', () => {
  const files = replay(units, labels);
  equal(verify(files, []).length, 50);
  throws(() => verify([], []));
  throws(() => replay(units.subarray(1), labels));
});

test('SF Display regular at 28 matches the HarfBuzz fc advance and excludes the 81st glyph', () => {
  const { font } = replay(units, labels).find(f => f.name === 'SF' && f.optical === 28 && f.style === 'regular');
  const scale = 2048 / font.em;
  equal(font.zero * scale, 1242);
  equal(font.kern('f', 'c') * scale, -100);
  equal(font.kern('c', 'f'), 0);
  const text = 'fc'.repeat(40) + 'f';
  const advance = [...text].reduce((sum, c, i) =>
    sum + font.width(c) + (i ? font.kern(text[i - 1], c) : 0), 0);
  equal(advance * scale, 62542);
  ok(advance < 50.5 * font.zero);
  for (const run of [text, 'W'.repeat(90) + text + 'W'.repeat(90)]) {
    ok(length(measuredStyle(run), font, false) < advance);
  }
});
