// The content id half of checkpoint-store.js: the JSON text of a copy the reader made, its SHA-256, and a deep
// freeze. It runs on built-ins taken at load and reads only own data of copies of our own, so no toJSON, iterator or
// prototype member a page plants decides an id. The text is JSON.stringify's for that copy: keys in own order.

const apply = Reflect.apply, keysOf = Object.keys, freeze = Object.freeze, isFrozen = Object.isFrozen;
const isArray = Array.isArray, stringify = JSON.stringify, charCodeAt = String.prototype.charCodeAt;
const floor = Math.floor, ceil = Math.ceil, SavedUint8Array = Uint8Array, SavedUint32Array = Uint32Array;
const HEX = '0123456789abcdef';

// The 64 SHA-256 round constants, in order (FIPS 180-4).
const rounds = [
  1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221,
  3624381080, 310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580,
  3835390401, 4022224774, 264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986,
  2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711, 113926993, 338241895,
  666307205, 773529912, 1294757372, 1396182291, 1695183700, 1986661051, 2177026350, 2456956037,
  2730485921, 2820302411, 3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344,
  430227734, 506948616, 659060556, 883997877, 958139571, 1322822218, 1537002063, 1747873779,
  1955562222, 2024104815, 2227730452, 2361852424, 2428436474, 2756734187, 3204031479, 3329325298,
];
const START = [1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225];

/** JSON text of a copy: only strings, finite numbers, booleans, null and own data lists and records.
 * @param {unknown} value @returns {string} */
export function canonical(value) {
  if (value === null || typeof value !== 'object') return stringify(value);
  let out = '';
  if (isArray(value)) {
    const length = value.length;
    for (let i = 0; i < length; i++) out += `${i === 0 ? '' : ','}${canonical(value[i])}`;
    return `[${out}]`;
  }
  const record = /** @type {Record<string, unknown>} */ (value), keys = keysOf(record), count = keys.length;
  for (let i = 0; i < count; i++) out += `${i === 0 ? '' : ','}${stringify(keys[i])}:${canonical(record[keys[i]])}`;
  return `{${out}}`;
}

/** Freezes a copy, children first. A value already frozen is a shared copy met before. @param {unknown} value */
export function freezeTree(value) {
  if (value === null || typeof value !== 'object' || isFrozen(value)) return;
  const keys = keysOf(value), count = keys.length;
  for (let i = 0; i < count; i++) freezeTree(/** @type {Record<string, unknown>} */ (value)[keys[i]]);
  freeze(value);
}

/** UTF-8 bytes of well-formed text, and how many. @param {string} text */
function utf8(text) {
  const size = text.length, bytes = new SavedUint8Array(size * 3);
  let n = 0;
  for (let i = 0; i < size; i++) {
    let code = apply(charCodeAt, text, [i]);
    if (code >= 0xd800 && code < 0xdc00 && i + 1 < size) {
      const next = apply(charCodeAt, text, [i + 1]);
      if (next >= 0xdc00 && next < 0xe000) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) bytes[n++] = code;
    else if (code < 0x800) {
      bytes[n++] = 0xc0 | (code >>> 6);
      bytes[n++] = 0x80 | (code & 63);
    } else if (code < 0x10000) {
      bytes[n++] = 0xe0 | (code >>> 12);
      bytes[n++] = 0x80 | ((code >>> 6) & 63);
      bytes[n++] = 0x80 | (code & 63);
    } else {
      bytes[n++] = 0xf0 | (code >>> 18);
      bytes[n++] = 0x80 | ((code >>> 12) & 63);
      bytes[n++] = 0x80 | ((code >>> 6) & 63);
      bytes[n++] = 0x80 | (code & 63);
    }
  }
  return { bytes, count: n };
}

/** @param {number} word @param {number} bits */
const rotate = (word, bits) => (word >>> bits) | (word << (32 - bits));

/** Hash the UTF-8 bytes of well-formed JSON text, as lowercase hex. @param {string} json */
export function sha256(json) {
  const { bytes, count } = utf8(json);
  const total = ceil((count + 9) / 64) * 16, words = new SavedUint32Array(total);
  for (let i = 0; i < count; i++) words[i >>> 2] |= bytes[i] << (24 - (i % 4) * 8);
  words[count >>> 2] |= 128 << (24 - (count % 4) * 8);
  words[total - 2] = floor(count * 8 / 2 ** 32);
  words[total - 1] = count * 8;

  const state = new SavedUint32Array(8), schedule = new SavedUint32Array(64);
  for (let i = 0; i < 8; i++) state[i] = START[i];
  for (let offset = 0; offset < total; offset += 16) {
    for (let i = 0; i < 16; i++) schedule[i] = words[offset + i];
    for (let i = 16; i < 64; i++) {
      const x = schedule[i - 15], y = schedule[i - 2];
      const small0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const small1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      schedule[i] = schedule[i - 16] + small0 + schedule[i - 7] + small1;
    }
    let a = state[0], b = state[1], c = state[2], d = state[3], e = state[4], f = state[5], g = state[6];
    let h = state[7];
    for (let i = 0; i < 64; i++) {
      const large1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choose = (e & f) ^ (~e & g);
      const step = h + large1 + choose + rounds[i] + schedule[i];
      const large0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      h = g;
      g = f;
      f = e;
      e = (d + step) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (step + large0 + majority) >>> 0;
    }
    state[0] += a, state[1] += b, state[2] += c, state[3] += d;
    state[4] += e, state[5] += f, state[6] += g, state[7] += h;
  }
  let out = '';
  for (let i = 0; i < 8; i++) for (let shift = 28; shift >= 0; shift -= 4) out += HEX[(state[i] >>> shift) & 15];
  return out;
}
