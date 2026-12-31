// Exercise the file reader even on CI hosts with only the portable metrics. Synthetic glyph IDs and
// a default Latin kern feature. First lookup prefers the explicit pair, second is an extension lookup.
import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { positioning } from '../test-support/type-gpos.mjs';

const words = (...values) => {
  const data = Buffer.alloc(2 * values.length);
  values.forEach((value, i) => data.writeUInt16BE(value & 65535, i * 2));
  return data;
};

test('GPOS resolves PairPos 1 and 2, zero matches, class zero and cumulative extension lookups', () => {
  const script = Buffer.concat([words(1), Buffer.from('latn'), words(8, 4, 0, 0, 65535, 1, 0)]);
  const feature = Buffer.concat([words(1), Buffer.from('kern'), words(8, 0, 2, 0, 1)]);
  // PairSet for 10, with x placement before x advance and a separate second adjustment.
  const pairs = words(1, 12, 5, 4, 1, 18, 1, 1, 10, 2, 20, 200, -14, 4, 21, 200, 0, 0);
  // Coverage 10..11, first class 1 for glyph 10, second class 1 for glyphs 20..22.
  const classes = words(2, 24, 4, 0, 34, 42, 2, 2, 0, -3, -5, -7,
    2, 1, 10, 11, 0, 1, 10, 1, 1, 2, 1, 20, 22, 1);
  const first = Buffer.concat([words(2, 0, 2, 10, 10 + pairs.length), pairs, classes]);
  const second = Buffer.concat([words(9, 0, 1, 8, 1, 2, 0, 8), classes]);
  const header = words(1, 0, 10, 10 + script.length, 10 + script.length + feature.length);
  const data = Buffer.concat([header, script, feature, words(2, 6, 6 + first.length), first, second]);
  const kern = positioning(data);
  equal(kern(10, 20), -17);
  equal(kern(10, 21), -7);
  equal(kern(10, 22), -14);
  equal(kern(10, 23), -10);
  equal(kern(11, 20), -6);
  equal(kern(12, 20), 0);
  equal(positioning(undefined), undefined);
});
