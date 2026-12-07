import { acceptsFieldValue, fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { validateEnvelope } from '../ops/portable-envelope.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {Readonly<{ stage: 1, docId: string, doc: Data, schema: DocSchema, values: Data }>} StageOne */
/** @typedef {Readonly<{ candidate: Data, translation: Data, comparison: Data, decision: 'use-stage-2' }>} Overlay */
/** @typedef {Readonly<{ stage: 2, base: string, overlays: Partial<Record<Surface, Overlay>> }>} StageTwo */
/** @typedef {StageOne | StageTwo} Snapshot */
/** @typedef {Readonly<{ id: string, pinned: boolean, snapshot: Snapshot }>} Entry */
/** @typedef {Readonly<{ version: 1, entries: readonly Entry[] }>} Store */

const VERSION = 1;
const SURFACES = new Set(['web', 'email', 'tui']);
const trusted = new WeakSet();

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

/** @param {number} word @param {number} bits */
const rotate = (word, bits) => (word >>> bits) | (word << (32 - bits));

/** Hash the UTF-8 bytes of well-formed JSON text. @param {string} json */
function sha256(json) {
  const bytes = encodeURIComponent(json).replace(/%([0-9A-F]{2})/g, (_, pair) =>
    String.fromCharCode(parseInt(pair, 16)));
  const words = new Uint32Array(Math.ceil((bytes.length + 9) / 64) * 16);
  for (let i = 0; i < bytes.length; i++) words[i >>> 2] |= bytes.charCodeAt(i) << (24 - (i % 4) * 8);
  words[bytes.length >>> 2] |= 128 << (24 - (bytes.length % 4) * 8);
  words[words.length - 2] = Math.floor(bytes.length * 8 / 2 ** 32);
  words[words.length - 1] = bytes.length * 8;

  const state = new Uint32Array([
    1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225,
  ]);
  const schedule = new Uint32Array(64);
  for (let offset = 0; offset < words.length; offset += 16) {
    schedule.set(words.subarray(offset, offset + 16));
    for (let i = 16; i < 64; i++) {
      const x = schedule[i - 15], y = schedule[i - 2];
      const small0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const small1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      schedule[i] = schedule[i - 16] + small0 + schedule[i - 7] + small1;
    }

    let [a, b, c, d, e, f, g, h] = state;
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
    for (const [i, word] of [a, b, c, d, e, f, g, h].entries()) state[i] += word;
  }
  return Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('');
}

/** @param {string} path @param {string} message @returns {never} */
function refuse(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

/** @param {unknown} value @param {string[]} keys @returns {value is Data} */
function recordWith(value, keys) {
  return isDataRecord(value) && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

/** @param {unknown} value @returns {value is Data} */
const nonemptyRecord = (value) => isDataRecord(value) && Object.keys(value).length > 0;

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;

/** @param {unknown} value */
function freezeTree(value) {
  if (value === null || typeof value !== 'object') return;
  for (const child of Object.values(value)) freezeTree(child);
  Object.freeze(value);
}

/** @param {Data} data @param {string} path @returns {StageOne} */
function stageOne(data, path) {
  if (!recordWith(data, ['stage', 'docId', 'doc', 'schema', 'values']) || !named(data.docId))
    refuse(path, 'Stage 1 requires a document id, document, schema and values');
  const { doc, schema, values } = data;
  const [issue] = validateEnvelope({ version: VERSION, doc, schema, values, surfaces: { web: {} } });
  if (issue) refuse(`${path}.${issue.path}`, issue.message);
  for (const field of /** @type {DocSchema} */ (schema).fields) {
    const read = (parent, key) => isDataRecord(parent) && Object.hasOwn(parent, key) ? parent[key] : undefined;
    const value = fieldPath(field.name).reduce(read, values);
    if (value != null && !acceptsFieldValue(field.type, value))
      refuse(`${path}.values.${field.name}`, 'the stored field value has the wrong type');
  }
  return /** @type {StageOne} */ (/** @type {unknown} */ (data));
}

/** @param {Data} data @param {string} path @returns {StageTwo} */
function stageTwo(data, path) {
  if (!recordWith(data, ['stage', 'base', 'overlays']) || !named(data.base) || !nonemptyRecord(data.overlays))
    refuse(path, 'Stage 2 requires a base checkpoint id and at least one approved overlay');
  for (const [surface, overlay] of Object.entries(data.overlays)) {
    const at = `${path}.overlays.${surface}`;
    if (!SURFACES.has(surface)) refuse(at, 'expected a Tier-1 surface');
    if (!isDataRecord(overlay) || !nonemptyRecord(overlay.candidate) || overlay.decision !== 'use-stage-2'
      || !isDataRecord(overlay.translation) || overlay.translation.ok !== true
      || !Array.isArray(overlay.translation.violations) || overlay.translation.violations.length !== 0
      || !isDataRecord(overlay.comparison) || overlay.comparison.decision !== 'use-stage-2') {
      refuse(at, 'expected an approved Taste iteration with passing translation and comparison');
    }
  }
  return /** @type {StageTwo} */ (/** @type {unknown} */ (data));
}

/** @param {unknown} data @param {string} path @returns {Snapshot} */
function checkSnapshot(data, path) {
  if (isDataRecord(data)) {
    if (data.stage === 1) return stageOne(data, path);
    if (data.stage === 2) return stageTwo(data, path);
  }
  return refuse(path, 'expected a Stage 1 or Stage 2 snapshot');
}

/** copyData supplies sorted record keys. JSON preserves array order and encodes all supported scalar values. */
const contentId = (/** @type {string} */ json) => `checkpoint-v${VERSION}-${sha256(json)}`;

/** @param {Snapshot} snapshot @param {(id: string) => boolean} hasBase */
function checkBase(snapshot, hasBase) {
  if (snapshot.stage === 2 && !hasBase(snapshot.base))
    refuse('snapshot.base', 'expected a stored Stage 1 checkpoint');
}

/** @param {Entry[]} entries @returns {Store} */
function storeOf(entries) {
  const store = Object.freeze({ version: VERSION, entries: Object.freeze(entries) });
  trusted.add(store);
  return store;
}

/** Start empty or restore a JSON round-trip. Every restored entry and base link is checked before use.
 * @param {unknown} [initial] @returns {Store}
 */
export function createCheckpointStore(initial = { version: VERSION, entries: [] }) {
  if (initial && typeof initial === 'object' && trusted.has(initial)) return /** @type {Store} */ (initial);
  const data = copyData(initial, 'store', refuse);
  if (!recordWith(data, ['version', 'entries']) || data.version !== VERSION || !Array.isArray(data.entries))
    refuse('store', 'expected a version 1 checkpoint store');

  const seen = new Set();
  const bases = new Set();
  const entries = data.entries.map((entry, index) => {
    const at = `store.entries[${index}]`;
    if (!recordWith(entry, ['id', 'pinned', 'snapshot']) || typeof entry.pinned !== 'boolean')
      refuse(at, 'invalid checkpoint entry');
    const snapshot = checkSnapshot(entry.snapshot, `${at}.snapshot`);
    if (entry.id !== contentId(JSON.stringify(snapshot))) refuse(at, 'checkpoint fingerprint mismatch');
    if (seen.has(entry.id)) refuse(at, 'duplicate checkpoint id');
    seen.add(entry.id);
    if (snapshot.stage === 1) bases.add(entry.id);
    freezeTree(entry);
    return /** @type {Entry} */ (entry);
  });
  for (const { snapshot } of entries) checkBase(snapshot, (id) => bases.has(id));
  return storeOf(entries);
}

/** Save a detached snapshot. Saving the same content reuses its id and advances its recency while keeping its pin.
 * @param {Store} store @param {unknown} input @returns {{ store: Store, id: string }}
 */
export function saveCheckpoint(store, input) {
  store = createCheckpointStore(store);
  const snapshot = checkSnapshot(copyData(input, 'snapshot', refuse), 'snapshot');
  checkBase(snapshot, (key) => store.entries.some(({ id, snapshot }) => id === key && snapshot.stage === 1));
  const json = JSON.stringify(snapshot);
  const id = contentId(json);
  const existing = store.entries.find((entry) => entry.id === id);
  if (existing) {
    if (JSON.stringify(existing.snapshot) !== json) refuse('snapshot', 'checkpoint fingerprint collision');
    if (existing === store.entries.at(-1)) return { store, id };
    return { store: storeOf([...store.entries.filter((entry) => entry !== existing), existing]), id };
  }
  freezeTree(snapshot);
  const entry = Object.freeze({ id, pinned: false, snapshot });
  return { store: storeOf([...store.entries, entry]), id };
}

/** Load by content id. Stage 2 snapshots reference their full Stage 1 base by id.
 * @param {Store} store @param {string} id @returns {Snapshot | null}
 */
export function loadCheckpoint(store, id) {
  return createCheckpointStore(store).entries.find((entry) => entry.id === id)?.snapshot ?? null;
}

/** List immutable entries, newest save first. @param {Store} store */
export function listCheckpoints(store) {
  return Object.freeze(createCheckpointStore(store).entries.toReversed());
}

/** Return a store with the given pin state. @param {Store} store @param {string} id @param {boolean} [pinned] */
export function pinCheckpoint(store, id, pinned = true) {
  store = createCheckpointStore(store);
  const entry = store.entries.find((entry) => entry.id === id);
  if (!entry) refuse('id', 'unknown checkpoint');
  if (typeof pinned !== 'boolean') refuse('pinned', 'expected a boolean');
  if (entry.pinned === pinned) return store;
  return storeOf(store.entries.map((item) => item === entry ? Object.freeze({ ...item, pinned }) : item));
}

/** Keep pins, the latest Stage 1 snapshot per document, the newest `keep` entries and all retained bases.
 * @param {Store} store @param {number} [keep]
 */
export function pruneCheckpoints(store, keep = 0) {
  store = createCheckpointStore(store);
  if (!Number.isSafeInteger(keep) || keep < 0) refuse('keep', 'expected a nonnegative safe integer');
  const retained = new Set(), docs = new Set();
  const { entries } = store;
  for (let i = entries.length - 1; i >= 0; i--) {
    const { id, pinned, snapshot } = entries[i];
    if (pinned || i >= entries.length - keep) retained.add(id);
    if (snapshot.stage === 1 && !docs.has(snapshot.docId)) {
      docs.add(snapshot.docId);
      retained.add(id);
    }
    if (snapshot.stage === 2 && retained.has(id)) retained.add(snapshot.base);
  }
  if (retained.size === entries.length) return store;
  return storeOf(entries.filter(({ id }) => retained.has(id)));
}
