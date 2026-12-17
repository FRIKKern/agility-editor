import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {Data & { version: 1 | 2, doc: Data, schema?: Data, values?: Data, surfaces?: Record<string, Data> }}
 * Snapshot */

const CURRENT_VERSION = 2;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// A place is keyed by its block's id, and a block id may be any string (src/model/migrate-section.js), so in a
// section the snapshot keeps at doc.sections[n] (docs/PAGE-SHAPE.md), a key of layout.frames.<frame>.places that is
// one of that section's block ids is data, __proto__ included. `#` is a list index, `*` any record key.
const PLACES = ['doc', 'sections', '#', 'layout', 'frames', '*', 'places'];
const SECTION = 3;

/** The trail of a member still on the path from the snapshot to a section's places, or null off it: null, never
 * undefined, so canonicalJSON's root default cannot restart the path inside a subtree that left it.
 * @typedef {{ trail: (string | number)[], ids?: Set<unknown> }} Scope
 * @param {Scope | null} scope @param {string | number} member @param {Set<unknown>} [ids] @returns {Scope | null} */
function step(scope, member, ids) {
  const want = scope ? PLACES[scope.trail.length] : undefined;
  const on = want === '#' ? typeof member === 'number' : want === '*' ? typeof member === 'string' : want === member;
  if (!scope || want === undefined || !on) return null;
  return { trail: [...scope.trail, member], ids: scope.trail.length === SECTION ? ids : scope.ids };
}

/** A section's block ids, read from the JSON its checked blocks became, never from the input again.
 * @param {string} json */
function blockIds(json) {
  const blocks = JSON.parse(json);
  return new Set(Array.isArray(blocks) ? blocks.map((block) => isDataRecord(block) ? block.id : undefined) : []);
}

/** @param {string} message @returns {never} */
function invalid(message) {
  throw new TypeError(`Invalid document snapshot: ${message}`);
}

/** @param {object} object @param {string} key @param {string} path @returns {unknown} */
function readSlot(object, key, path) {
  const slot = Object.getOwnPropertyDescriptor(object, key);
  if (!slot?.enumerable || !Object.hasOwn(slot, 'value')) invalid(`${path} needs enumerable data properties`);
  return slot.value;
}

/** Emit record members directly so integer-like keys also follow string order. `blocks` sorts before `layout`, so
 * a section's block ids are known before its places are read.
 * @param {unknown} value @param {string} [path] @param {Set<object>} [ancestors] @param {Scope | null} [scope]
 * @returns {string}
 */
function canonicalJSON(value, path = 'snapshot', ancestors = new Set(), scope = { trail: [] }) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value))
    return JSON.stringify(value);
  const list = Array.isArray(value);
  if (!(list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value)))
    invalid(`${path} must be plain JSON data`);
  const object = /** @type {object} */ (value);
  if (ancestors.has(object)) invalid(`${path} contains a cycle`);
  if (ancestors.size >= 128) invalid(`${path} is nested too deeply`);
  const keys = Reflect.ownKeys(object);
  ancestors.add(object);

  let json;
  if (list) {
    const length = Object.getOwnPropertyDescriptor(object, 'length').value;
    if (keys.length !== length + 1) invalid(`${path} must be a dense JSON array`);
    const items = Array.from({ length }, (_, index) => {
      const at = `${path}[${index}]`;
      return canonicalJSON(readSlot(object, String(index), at), at, ancestors, step(scope, index));
    });
    json = `[${items.join(',')}]`;
  } else {
    const places = scope?.trail.length === PLACES.length;
    /** @type {Set<unknown> | undefined} */
    let ids;
    const members = keys.map((key) => {
      if (typeof key !== 'string') invalid(`${path} needs string keys`);
      return key;
    }).sort().map((key) => {
      if (UNSAFE_KEYS.has(key) && !(places && scope.ids?.has(key))) invalid(`${path} contains an unsafe key`);
      const at = `${path}.${key}`;
      const member = canonicalJSON(readSlot(object, key, at), at, ancestors, step(scope, key, ids));
      if (key === 'blocks' && scope?.trail.length === SECTION) ids = blockIds(member);
      return `${JSON.stringify(key)}:${member}`;
    });
    json = `{${members.join(',')}}`;
  }
  ancestors.delete(object);
  return json;
}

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
  const bytes = new TextEncoder().encode(json);
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const input = new DataView(padded.buffer);
  const bitLength = bytes.length * 8;
  input.setUint32(padded.length - 8, Math.floor(bitLength / 2 ** 32));
  input.setUint32(padded.length - 4, bitLength);
  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = input.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      words[i] = words[i - 16] + s0 + words[i - 7] + s1;
    }
    let [a, b, c, d, e, f, g, h] = state;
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
    [a, b, c, d, e, f, g, h].forEach((word, i) => { state[i] += word; });
  }
  return 'sha256:' + Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('');
}

/** @param {unknown} profiles @returns {Record<string, Data>} */
function canonicalSurfaces(profiles) {
  if (!isDataRecord(profiles)) invalid('surfaces must be a profile map');
  /** @type {Map<string, Data>} */
  const surfaces = new Map();
  for (const [key, profile] of Object.entries(profiles)) {
    const surface = normalizeSurfaceId(key);
    if (!isDataRecord(profile)) invalid(`${surface} must have a profile object`);
    if (surfaces.has(surface)) invalid(`duplicate ${surface} profile`);
    surfaces.set(surface, profile);
  }
  return Object.fromEntries(surfaces);
}

/** @param {unknown} version @returns {version is 1 | 2} */
const supportedVersion = (version) => version === 1 || version === CURRENT_VERSION;

/** Upgrade a detached payload. V1 used the legacy mail profile key.
 * @param {unknown} snapshot @param {unknown} target @returns {Snapshot}
 */
function upgrade(snapshot, target) {
  if (!isDataRecord(snapshot) || !Object.hasOwn(snapshot, 'doc') || !isDataRecord(snapshot.doc))
    invalid('expected a doc object');
  if (!Object.hasOwn(snapshot, 'version') || !supportedVersion(snapshot.version) || !supportedVersion(target))
    invalid('unsupported schema version');
  if (target < snapshot.version) invalid('schema downgrade is unsupported');
  for (const key of ['schema', 'values']) {
    if (Object.hasOwn(snapshot, key) && !isDataRecord(snapshot[key])) invalid(`${key} must be an object`);
  }
  if (Object.hasOwn(snapshot, 'surfaces')) {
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
  return upgrade(JSON.parse(canonicalJSON(snapshot)), targetVersion);
}

/** @param {string} json @param {string} digest */
const pack = (json, digest) => `{"checksum":"${digest}","snapshot":${json}}`;

/** Encode a payload with doc and optional version, schema, values and Tier-1 surfaces.
 * @param {unknown} snapshot @returns {string}
 */
export function encodeDocSnapshot(snapshot) {
  const data = JSON.parse(canonicalJSON(snapshot));
  const versioned = isDataRecord(data) && !Object.hasOwn(data, 'version')
    ? { ...data, version: CURRENT_VERSION } : data;
  const json = canonicalJSON(upgrade(versioned, CURRENT_VERSION));
  return pack(json, checksum(json));
}

/** Verify the canonical wire text before upgrading and returning its payload.
 * @param {unknown} raw @returns {Snapshot}
 */
export function decodeDocSnapshot(raw) {
  if (typeof raw !== 'string') invalid('expected JSON text');
  let wire;
  try { wire = JSON.parse(raw); } catch { invalid('malformed JSON'); }
  if (!isDataRecord(wire) || !Object.hasOwn(wire, 'snapshot') || !Object.hasOwn(wire, 'checksum'))
    invalid('expected a checksum and snapshot');
  const json = canonicalJSON(wire.snapshot);
  const digest = checksum(json);
  if (wire.checksum !== digest) invalid('checksum mismatch');
  if (raw !== pack(json, digest)) invalid('expected canonical JSON');
  return upgrade(wire.snapshot, CURRENT_VERSION);
}
