// Whether a picture's colour profile (ICC) is plain sRGB, told by its numbers and not by its name. sRGB is what a
// browser takes a picture without a profile for, so such a profile, with the names and texts it can hold, is left out
// and no colour changes. Any other profile, or one that can't be followed, is not sRGB. Pure, and it never throws.
import { big16, big32, words } from './picture-bytes.js';

/** Where red, green and blue lie, as a profile writes them. @type {Record<string, number[]>} */
const PRIMARIES = { rXYZ: [0.4361, 0.2225, 0.0139], gXYZ: [0.3851, 0.7169, 0.0971], bXYZ: [0.1431, 0.0606, 0.7141] };
const CURVES = ['rTRC', 'gTRC', 'bTRC'];
/** How much light three steps of the sRGB curve give. */
const LIGHT = [[0.1, 0.01002], [0.5, 0.21404], [0.9, 0.78741]];
const NEAR = 0.002;

/** A signed number with 16 bits after the point. @param {Uint8Array} b @param {number} at */
const fixed = (b, at) => (big32(b, at) | 0) / 65536;

/** The light a curve gives for `x`, or NaN. @param {Uint8Array} b @param {number} at @param {number} length
 * @param {number} x */
function light(b, at, length, x) {
  const kind = words(b, at, 4);
  if (kind === 'para' && length >= 16) {
    const shape = big16(b, at + 8), count = [1, 3, 4, 5, 7][shape];
    if (!count || length < 12 + count * 4) return NaN;
    const [g, a = 1, c = 0, slope = 0, from = 0, up = 0, low = 0] =
      Array.from({ length: count }, (_, i) => fixed(b, at + 12 + i * 4));
    if (shape < 3) return shape === 0 ? x ** g : NaN;
    return x >= from ? (a * x + c) ** g + up : slope * x + low;
  }
  if (kind !== 'curv' || length < 12) return NaN;
  const count = big32(b, at + 8), place = x * (count - 1), i = Math.floor(place);
  if (count < 2 || length < 12 + count * 2) return NaN;
  const [one, two] = [i, Math.min(i + 1, count - 1)].map((n) => big16(b, at + 12 + n * 2) / 65535);
  return one + (two - one) * (place - i);
}

/** @param {Uint8Array} b @param {number} at @param {number} end where the profile starts and ends */
export function isSrgb(b, at, end) {
  if (end > b.length || end - at < 132) return false;
  if (words(b, at + 36, 4) !== 'acsp' || words(b, at + 16, 4) !== 'RGB ') return false;
  const count = big32(b, at + 128), tags = new Map();
  if (count > 100 || at + 132 + count * 12 > end) return false;
  for (let entry = at + 132; entry < at + 132 + count * 12; entry += 12) {
    const from = at + big32(b, entry + 4), length = big32(b, entry + 8);
    if (from + length > end) return false;
    tags.set(words(b, entry, 4), [from, length]);
  }
  if ([...tags.keys()].some((name) => /^(?:A2B|B2A|D2B|B2D)/.test(name))) return false; // a table that overrides these
  for (const name in PRIMARIES) {
    const [from, length] = tags.get(name) ?? [0, 0];
    if (length < 20) return false;
    if (PRIMARIES[name].some((want, i) => Math.abs(fixed(b, from + 8 + i * 4) - want) >= NEAR)) return false;
  }
  return CURVES.every((name) => tags.has(name)
    && LIGHT.every(([x, want]) => Math.abs(light(b, tags.get(name)[0], tags.get(name)[1], x) - want) < NEAR));
}
