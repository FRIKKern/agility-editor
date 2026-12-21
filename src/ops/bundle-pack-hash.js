// The digest bundle-pack.js stamps: SHA-256 of a value's canonical JSON, keys in string order. It runs only on data
// the bundle reader already copied, or on records built here, and every built-in it calls is taken at load, so
// page code that later replaces a typed-array, string, number, JSON or Array member cannot change a digest.
import { isDataRecord } from '../model/intent.js';
import { sortKeys } from './bundle-pack-read.js';

/** @typedef {import('./bundle-pack-read.js').Reader} Reader */

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedJSON = JSON;
const SavedUint8Array = Uint8Array, SavedUint32Array = Uint32Array, SavedDataView = DataView;
const apply = SavedReflect.apply, construct = SavedReflect.construct, describe = SavedReflect.getOwnPropertyDescriptor;
const protoOf = SavedReflect.getPrototypeOf, keysOf = SavedObject.keys, isArray = SavedArray.isArray;
const stringify = SavedJSON.stringify;
const TYPED = protoOf(SavedUint8Array.prototype);
const typedLength = describe(TYPED, 'length').get, typedBuffer = describe(TYPED, 'buffer').get;
const getUint32 = SavedDataView.prototype.getUint32, setUint32 = SavedDataView.prototype.setUint32;
const encode = TextEncoder.prototype.encode, encoder = new TextEncoder();
const toText = Number.prototype.toString, padStart = String.prototype.padStart, ceil = Math.ceil, floor = Math.floor;

const INITIAL = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const ROUND = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** @param {number} word @param {number} bits */
const rotate = (word, bits) => (word >>> bits) | (word << (32 - bits));

/** SHA-256 of a string's UTF-8 bytes, as `sha256:` and 64 hex digits. @param {string} value */
function sha256(value) {
  const bytes = apply(encode, encoder, [value]), size = apply(typedLength, bytes, []);
  const total = ceil((size + 9) / 64) * 64;
  const padded = construct(SavedUint8Array, [total]);
  for (let i = 0; i < size; i++) padded[i] = bytes[i];
  padded[size] = 0x80;
  const view = construct(SavedDataView, [apply(typedBuffer, padded, [])]);
  // The bit length as a big-endian 64-bit word, high half then low half.
  apply(setUint32, view, [total - 8, floor(size / 0x20000000)]);
  apply(setUint32, view, [total - 4, (size * 8) >>> 0]);
  const state = construct(SavedUint32Array, [8]), words = construct(SavedUint32Array, [64]);
  const work = construct(SavedUint32Array, [8]);
  for (let i = 0; i < 8; i++) state[i] = INITIAL[i];
  for (let offset = 0; offset < total; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = apply(getUint32, view, [offset + 4 * i]);
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      words[i] = words[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + words[i - 7]
        + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10));
    }
    for (let i = 0; i < 8; i++) work[i] = state[i];
    for (let i = 0; i < 64; i++) {
      const a = work[0], b = work[1], c = work[2], e = work[4], f = work[5], g = work[6], h = work[7];
      const choice = (e & f) ^ (~e & g), majority = (a & b) ^ (a & c) ^ (b & c);
      const first = h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + choice + ROUND[i] + words[i];
      const second = (rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + majority;
      work[7] = g; work[6] = f; work[5] = e; work[4] = (work[3] + first) >>> 0;
      work[3] = c; work[2] = b; work[1] = a; work[0] = (first + second) >>> 0;
    }
    for (let i = 0; i < 8; i++) state[i] += work[i];
  }
  let hex = 'sha256:';
  for (let i = 0; i < 8; i++) hex += apply(padStart, apply(toText, state[i], [16]), [8, '0']);
  return hex;
}

/** Canonical JSON of copied data: lists in order, records with their keys in string order, each comparison of
 * that sort spent from the call's budget. @param {unknown} value @param {Reader} reader @returns {string} */
export function canonical(value, reader) {
  if (apply(isArray, undefined, [value])) {
    const list = /** @type {unknown[]} */ (value);
    let out = '';
    for (let i = 0; i < list.length; i++) {
      const part = canonical(list[i], reader);
      out += `${i ? ',' : ''}${part === undefined ? '' : part}`;
    }
    return `[${out}]`;
  }
  if (!isDataRecord(value)) return apply(stringify, undefined, [value]);
  const keys = apply(keysOf, undefined, [value]);
  sortKeys(reader, keys);
  let out = '';
  for (let i = 0; i < keys.length; i++) {
    out += `${i ? ',' : ''}${apply(stringify, undefined, [keys[i]])}:${canonical(value[keys[i]], reader)}`;
  }
  return `{${out}}`;
}

/** @param {unknown} value @param {Reader} reader */
export const hash = (value, reader) => sha256(canonical(value, reader));
