// A document snapshot as canonical, checksummed JSON, beside page code that may replace a JSON, Reflect, Object,
// typed-array, DataView, TextEncoder, Math, Number or String member: the caller's value is read once as own data
// (doc-snapshot-read.js), and the checksum and upgrade run on built-ins taken here, at load, over our own data.
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';
import { canonicalJSON, invalid, put } from './doc-snapshot-read.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {Data & { version: 1 | 2, doc: Data, schema?: Data, values?: Data, surfaces?: Record<string, Data> }}
 * Snapshot */

const apply = Reflect.apply, construct = Reflect.construct, hasOwn = Object.hasOwn, keysOf = Object.keys;
const parse = JSON.parse, ceil = Math.ceil, floor = Math.floor;
const SavedUint8Array = Uint8Array, SavedUint32Array = Uint32Array, SavedDataView = DataView;
const SavedArrayBuffer = ArrayBuffer;
const TYPED = /** @type {Uint8Array} */ (Reflect.getPrototypeOf(Uint8Array.prototype));
const typedLength = /** @type {() => number} */ (Reflect.getOwnPropertyDescriptor(TYPED, 'length')?.get);
const typedSet = TYPED.set, encode = TextEncoder.prototype.encode, encoder = new TextEncoder();
const getUint32 = DataView.prototype.getUint32, setUint32 = DataView.prototype.setUint32;
const hex = Number.prototype.toString, padStart = String.prototype.padStart;

const CURRENT_VERSION = 2;
const SLOTS = ['schema', 'values'];

/** JSON text parsed by the saved parse. @param {string} text @returns {unknown} */
const parseJson = (text) => apply(parse, undefined, [text]);

// SHA-256 round constants in FIPS 180-4 order.
const ROUNDS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

// SHA-256 initial hash values in FIPS 180-4 order.
const START = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

/** @param {number} word @param {number} bits */
const rotate = (word, bits) => (word >>> bits) | (word << (32 - bits));

/** @param {string} json */
function checksum(json) {
  const bytes = apply(encode, encoder, [json]), size = apply(typedLength, bytes, []);
  const total = ceil((size + 9) / 64) * 64, buffer = construct(SavedArrayBuffer, [total]);
  const padded = construct(SavedUint8Array, [buffer]), input = construct(SavedDataView, [buffer]);
  apply(typedSet, padded, [bytes]);
  padded[size] = 0x80;
  const bitLength = size * 8;
  apply(setUint32, input, [total - 8, floor(bitLength / 2 ** 32)]);
  apply(setUint32, input, [total - 4, bitLength]);
  const state = construct(SavedUint32Array, [8]), at = construct(SavedUint32Array, [8]);
  for (let i = 0; i < 8; i++) state[i] = START[i];
  const words = construct(SavedUint32Array, [64]);

  for (let offset = 0; offset < total; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = apply(getUint32, input, [offset + i * 4]);
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      words[i] = words[i - 16] + s0 + words[i - 7] + s1;
    }
    for (let i = 0; i < 8; i++) at[i] = state[i];
    let a = at[0], b = at[1], c = at[2], d = at[3], e = at[4], f = at[5], g = at[6], h = at[7];
    for (let i = 0; i < 64; i++) {
      const sum1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choose = (e & f) ^ (~e & g);
      const step = h + sum1 + choose + ROUNDS[i] + words[i];
      const sum0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      h = g;
      g = f;
      f = e;
      e = (d + step) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (step + sum0 + majority) >>> 0;
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d;
    state[4] += e; state[5] += f; state[6] += g; state[7] += h;
  }
  let out = 'sha256:';
  for (let i = 0; i < 8; i++) out += apply(padStart, apply(hex, state[i], [16]), [8, '0']);
  return out;
}

/** Our parsed profile map with each surface named once, in its own key order. @param {unknown} profiles
 * @returns {Record<string, Data>} */
function canonicalSurfaces(profiles) {
  if (!isDataRecord(profiles)) invalid('surfaces must be a profile map');
  const map = /** @type {Data} */ (profiles), keys = apply(keysOf, undefined, [map]);
  /** @type {Record<string, Data>} */ const surfaces = {};
  for (let i = 0; i < keys.length; i++) {
    const surface = normalizeSurfaceId(keys[i]), profile = map[keys[i]];
    if (!isDataRecord(profile)) invalid(`${surface} must have a profile object`);
    if (apply(hasOwn, undefined, [surfaces, surface])) invalid(`duplicate ${surface} profile`);
    put(surfaces, surface, profile);
  }
  return surfaces;
}

/** @param {unknown} version @returns {version is 1 | 2} */
const supportedVersion = (version) => version === 1 || version === CURRENT_VERSION;
/** @param {object} data @param {string} key */
const owns = (data, key) => apply(hasOwn, undefined, [data, key]);

/** Upgrade a detached payload, our own parse of canonical text. V1 used the legacy mail profile key.
 * @param {unknown} snapshot @param {unknown} target @returns {Snapshot}
 */
function upgrade(snapshot, target) {
  if (!isDataRecord(snapshot) || !owns(snapshot, 'doc') || !isDataRecord(snapshot.doc))
    invalid('expected a doc object');
  if (!owns(snapshot, 'version') || !supportedVersion(snapshot.version) || !supportedVersion(target))
    invalid('unsupported schema version');
  if (target < snapshot.version) invalid('schema downgrade is unsupported');
  for (let i = 0; i < SLOTS.length; i++) {
    const key = SLOTS[i];
    if (owns(snapshot, key) && !isDataRecord(snapshot[key])) invalid(`${key} must be an object`);
  }
  if (owns(snapshot, 'surfaces')) {
    const surfaces = canonicalSurfaces(snapshot.surfaces);
    if (target === CURRENT_VERSION) put(snapshot, 'surfaces', surfaces);
  }
  put(snapshot, 'version', target);
  return /** @type {Snapshot} */ (snapshot);
}

/** Upgrade a versioned payload to the current schema by default, returning detached JSON data.
 * @param {unknown} snapshot @param {unknown} [targetVersion]
 */
export function migrateSnapshotVersion(snapshot, targetVersion = CURRENT_VERSION) {
  return upgrade(parseJson(canonicalJSON(snapshot)), targetVersion);
}

/** @param {string} json @param {string} digest */
const pack = (json, digest) => `{"checksum":"${digest}","snapshot":${json}}`;

/** Encode a payload with doc and optional version, schema, values and Tier-1 surfaces.
 * @param {unknown} snapshot @returns {string}
 */
export function encodeDocSnapshot(snapshot) {
  const data = parseJson(canonicalJSON(snapshot));
  const versioned = isDataRecord(data) && !owns(data, 'version') ? { ...data, version: CURRENT_VERSION } : data;
  const json = canonicalJSON(upgrade(versioned, CURRENT_VERSION));
  return pack(json, checksum(json));
}

/** Verify the canonical wire text before upgrading and returning its payload.
 * @param {unknown} raw @returns {Snapshot}
 */
export function decodeDocSnapshot(raw) {
  if (typeof raw !== 'string') invalid('expected JSON text');
  /** @type {unknown} */ let wire;
  try { wire = parseJson(raw); } catch { invalid('malformed JSON'); }
  if (!isDataRecord(wire) || !owns(wire, 'snapshot') || !owns(wire, 'checksum'))
    invalid('expected a checksum and snapshot');
  const json = canonicalJSON(wire.snapshot);
  const digest = checksum(json);
  if (wire.checksum !== digest) invalid('checksum mismatch');
  if (raw !== pack(json, digest)) invalid('expected canonical JSON');
  return upgrade(wire.snapshot, CURRENT_VERSION);
}
