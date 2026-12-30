// An sRGB profile is known by its numbers, so a small picture that has one is stored as it was, without it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPicture } from '../src/model/picture-file.js';
import { part } from '../test-support/photo-files.mjs';

const SRGB = [[0.43607, 0.22249, 0.01392], [0.38515, 0.71687, 0.09708], [0.14307, 0.06061, 0.7141]];
const P3 = [[0.51512, 0.2412, -0.00105], [0.29198, 0.69225, 0.04189], [0.1571, 0.06657, 0.78407]];
const number = (/** @type {number} */ value) => {
  const out = Buffer.alloc(4);
  out.writeInt32BE(Math.round(value * 65536));
  return out;
};
const formula = Buffer.concat([Buffer.from('para\0\0\0\0\0\x03\0\0', 'latin1'),
  ...[2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].map(number)]);

/** @param {number[][]} primaries @param {Buffer} curve @param {[string, Buffer][]} [more] */
function profile(primaries, curve, more = []) {
  /** @type {[string, Buffer][]} */ const tags = [...['r', 'g', 'b'].flatMap((name, i) =>
    /** @type {[string, Buffer][]} */ ([[`${name}XYZ`, Buffer.concat([Buffer.from('XYZ \0\0\0\0'),
      ...primaries[i].map(number)])], [`${name}TRC`, curve]])), ...more];
  const head = Buffer.alloc(132 + tags.length * 12);
  head.write('RGB ', 16);
  head.write('acsp', 36);
  head.writeUInt32BE(tags.length, 128);
  let at = head.length;
  tags.forEach(([name, data], i) => {
    head.write(name, 132 + i * 12);
    head.writeUInt32BE(at, 136 + i * 12);
    head.writeUInt32BE(data.length, 140 + i * 12);
    at += data.length;
  });
  return Buffer.concat([head, ...tags.map(([, data]) => data)]);
}

test('a small JPEG loses an sRGB profile and is otherwise stored byte for byte', () => {
  const start = Buffer.from([0xff, 0xd8]), frame = part(0xc0, Buffer.from([8, 0, 30, 0, 40, 1, 1, 0x11, 0]));
  const scan = Buffer.from([0xff, 0xda, 0, 4, 1, 1, 7, 8, 9, 0xff, 0xd9]);
  const colours = (/** @type {Buffer} */ made, of = 1) =>
    part(0xe2, Buffer.concat([Buffer.from('ICC_PROFILE\0'), Buffer.from([1, of]), made]));
  const read = (/** @type {Buffer} */ more) => {
    const clean = readPicture(new Uint8Array(Buffer.concat([start, more, frame, scan])))?.clean;
    return clean && Buffer.from(clean).toString('hex');
  };
  assert.equal(read(colours(profile(SRGB, formula))), Buffer.concat([start, frame, scan]).toString('hex'));
  assert.equal(read(colours(profile(P3, formula))), null, 'drawn again, so its colours stay right');
  assert.equal(read(colours(profile(SRGB, formula), 2)), null, 'only one part of two');
});
