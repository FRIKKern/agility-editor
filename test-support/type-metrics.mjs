// Portable hmtx/kern extract for CI hosts without both font sets. Preserve exact em fractions for each
// glyph in the printable, floor and dense suites. No outlines, shaping or production calibration tables.
// The standalone proof compares the decompressed bytes with a fresh extract from the original font files.
import { ok } from 'node:assert/strict';
import { dense, floor } from './type-dense.mjs';

const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
const extras = [...floor, ...dense].join('').normalize('NFC').replace(/[\u200b-\u200d\ufeff]/gu, '');
const chars = [...new Set([...ascii, ...extras, ...extras.toUpperCase()])];
const units = 256000; // lcm(2048, 1000)
const stride = chars.length + chars.length ** 2;

export function extract(files, stack) {
  const data = Buffer.alloc(files.length * stride * 4);
  let offset = 0;
  function put(value) {
    ok(Number.isInteger(value));
    offset = data.writeInt32LE(value, offset);
  }
  for (const { font } of files) {
    const fonts = chars.map(c => font.has(c) ? font : stack.find(f => f.has(c)));
    for (const [i, f] of fonts.entries()) put(f.width(chars[i]) * units / f.em);
    for (const [i, f] of fonts.entries()) {
      for (const [j, g] of fonts.entries()) put(f === g ? f.kern(chars[i], chars[j]) * units / f.em : 0);
    }
  }
  return data;
}

export function replay(bytes, labels) {
  const index = new Map(chars.map((c, i) => [c, i]));
  const at = c => {
    ok(index.has(c), 'unknown reference glyph ' + c);
    return index.get(c);
  };
  ok(bytes.length === labels.length * stride * 4);
  return labels.map(({ name, optical, style }, i) => {
    const read = n => bytes.readInt32LE(4 * (i * stride + n));
    const width = c => read(at(c));
    const kern = (a, b) => read(chars.length + chars.length * at(a) + at(b));
    return { name, optical, style, font: { em: units, zero: width('0'), width, kern, has: c => index.has(c) } };
  });
}
