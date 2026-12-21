import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';
import { canonicalJSON, hasOwn, invalid, parse, put } from './doc-snapshot-read.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {Data & { version: 1 | 2, doc: Data, schema?: Data, values?: Data, surfaces?: Record<string, Data> }}
 * Snapshot */

// Built-ins are taken at load and called through the saved Reflect.apply; the caller's snapshot is read once, as own
// data, by doc-snapshot-read.js, and everything after that reads our own parsed copy, by index.
const apply = Reflect.apply, construct = Reflect.construct, SavedUint8Array = Uint8Array, SavedDataView = DataView;
const SavedUint32Array = Uint32Array, encodeText = TextEncoder.prototype.encode, ENCODER = new TextEncoder();
const setBytes = Uint8Array.prototype.set, getUint32 = DataView.prototype.getUint32;
const setUint32 = DataView.prototype.setUint32, ceil = Math.ceil, floor = Math.floor;
const hexOf = Number.prototype.toString, padStart = String.prototype.padStart, ownKeys = Reflect.ownKeys;
const SavedArrayBuffer = ArrayBuffer, sizeOf = /** @type {() => number} */ (Reflect.getOwnPropertyDescriptor(
  Reflect.getPrototypeOf(Uint8Array.prototype), 'length')?.get);

const CURRENT_VERSION = 2;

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

/** @param {number} word @param {number} bits */
const rotate = (word, bits) => (word >>> bits) | (word << (32 - bits));

/** @param {string} json */
function checksum(json) {
  const bytes = /** @type {Uint8Array} */ (apply(encodeText, ENCODER, [json]));
  const count = apply(sizeOf, bytes, []), size = apply(ceil, undefined, [(count + 9) / 64]) * 64;
  const buffer = construct(SavedArrayBuffer, [size]), padded = construct(SavedUint8Array, [buffer]);
  apply(setBytes, padded, [bytes]);
  padded[count] = 0x80;
  const input = construct(SavedDataView, [buffer]);
  const bitLength = count * 8;
  apply(setUint32, input, [size - 8, apply(floor, undefined, [bitLength / 2 ** 32])]);
  apply(setUint32, input, [size - 4, bitLength]);
  const state = construct(SavedUint32Array, [8]), start = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  for (let i = 0; i < 8; i++) state[i] = start[i];
  const words = construct(SavedUint32Array, [64]), work = construct(SavedUint32Array, [8]);

  for (let offset = 0; offset < size; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = apply(getUint32, input, [offset + i * 4]);
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      words[i] = words[i - 16] + s0 + words[i - 7] + s1;
    }
    for (let i = 0; i < 8; i++) work[i] = state[i];
    let a = work[0], b = work[1], c = work[2], d = work[3], e = work[4], f = work[5], g = work[6], h = work[7];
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
  let hex = 'sha256:';
  for (let i = 0; i < 8; i++) hex += apply(padStart, apply(hexOf, state[i], [16]), [8, '0']);
  return hex;
}

/** Each profile under its canonical surface id, in key order, read from our own parsed copy.
 * @param {unknown} profiles @returns {Record<string, Data>} */
function canonicalSurfaces(profiles) {
  if (!isDataRecord(profiles)) invalid('surfaces must be a profile map');
  const map = /** @type {Data} */ (profiles), keys = apply(ownKeys, undefined, [map]);
  /** @type {Record<string, Data>} */ const surfaces = {};
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    const surface = normalizeSurfaceId(key), profile = map[key];
    if (!isDataRecord(profile)) invalid(`${surface} must have a profile object`);
    if (hasOwn(surfaces, surface)) invalid(`duplicate ${surface} profile`);
    put(surfaces, surface, profile);
  }
  return surfaces;
}

/** @param {unknown} version @returns {version is 1 | 2} */
const supportedVersion = (version) => version === 1 || version === CURRENT_VERSION;

/** Upgrade a detached payload. V1 used the legacy mail profile key.
 * @param {unknown} snapshot @param {unknown} target @returns {Snapshot}
 */
function upgrade(snapshot, target) {
  if (!isDataRecord(snapshot) || !hasOwn(snapshot, 'doc') || !isDataRecord(snapshot.doc))
    invalid('expected a doc object');
  if (!hasOwn(snapshot, 'version') || !supportedVersion(snapshot.version) || !supportedVersion(target))
    invalid('unsupported schema version');
  if (target < snapshot.version) invalid('schema downgrade is unsupported');
  if (hasOwn(snapshot, 'schema') && !isDataRecord(snapshot.schema)) invalid('schema must be an object');
  if (hasOwn(snapshot, 'values') && !isDataRecord(snapshot.values)) invalid('values must be an object');
  if (hasOwn(snapshot, 'surfaces')) {
    const surfaces = canonicalSurfaces(snapshot.surfaces);
    if (target === CURRENT_VERSION) snapshot.surfaces = surfaces;
  }
  snapshot.version = target;
  return /** @type {Snapshot} */ (snapshot);
}

/** Upgrade a versioned payload to the current schema by default, returning detached JSON data.
 * @param {unknown} snapshot @param {unknown} [targetVersion]
 */
export function migrateSnapshotVersion(snapshot, targetVersion = CURRENT_VERSION) {
  return upgrade(parse(canonicalJSON(snapshot)), targetVersion);
}

/** @param {string} json @param {string} digest */
const pack = (json, digest) => `{"checksum":"${digest}","snapshot":${json}}`;

/** Encode a payload with doc and optional version, schema, values and Tier-1 surfaces.
 * @param {unknown} snapshot @returns {string}
 */
export function encodeDocSnapshot(snapshot) {
  const data = parse(canonicalJSON(snapshot));
  const versioned = isDataRecord(data) && !hasOwn(data, 'version')
    ? { ...data, version: CURRENT_VERSION } : data;
  const json = canonicalJSON(upgrade(versioned, CURRENT_VERSION), Infinity);
  return pack(json, checksum(json));
}

/** Verify the canonical wire text before upgrading and returning its payload.
 * @param {unknown} raw @returns {Snapshot}
 */
export function decodeDocSnapshot(raw) {
  if (typeof raw !== 'string') invalid('expected JSON text');
  let wire;
  try {
    wire = parse(raw);
  } catch {
    invalid('malformed JSON');
  }
  if (!isDataRecord(wire) || !hasOwn(wire, 'snapshot') || !hasOwn(wire, 'checksum'))
    invalid('expected a checksum and snapshot');
  const json = canonicalJSON(wire.snapshot, Infinity);
  const digest = checksum(json);
  if (wire.checksum !== digest) invalid('checksum mismatch');
  if (raw !== pack(json, digest)) invalid('expected canonical JSON');
  return upgrade(wire.snapshot, CURRENT_VERSION);
}
