// A content-addressed store of Stage 1 and Stage 2 snapshots. Each public call reads what a caller hands in once, as
// own data, through one reader of its own (checkpoint-store-read.js); every check after that runs on the copy, by
// own fields only, so no getter, trap, planted prototype member or replaced built-in decides an answer. A store is
// trusted only once every read and check of the call has passed. Built-ins are taken at load.
import { checkSnapshot, own, recordWith, refuse } from './checkpoint-store-check.js';
import { canonical, freezeTree, sha256 } from './checkpoint-store-hash.js';
import { STEPS, costOf, newReader } from './checkpoint-store-read.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {Readonly<{ stage: 1, docId: string, doc: Data, schema: DocSchema, values: Data }>} StageOne */
/** @typedef {Readonly<{ candidate: Data, translation: Data, comparison: Data, decision: 'use-stage-2' }>} Overlay */
/** @typedef {Readonly<{ stage: 2, base: string, overlays: Partial<Record<Surface, Overlay>> }>} StageTwo */
/** @typedef {StageOne | StageTwo} Snapshot */
/** @typedef {Readonly<{ id: string, pinned: boolean, snapshot: Snapshot }>} Entry */
/** @typedef {Readonly<{ version: 1, entries: readonly Entry[] }>} Store */
/** @typedef {import('./checkpoint-store-read.js').Reader} Reader */

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const freeze = Object.freeze, isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const SavedSet = Set, setHas = Set.prototype.has, setAdd = Set.prototype.add;
const SavedWeakSet = WeakSet, weakHas = WeakSet.prototype.has, weakAdd = WeakSet.prototype.add;

const VERSION = 1;
const STORE = ['version', 'entries'], ENTRY = ['id', 'pinned', 'snapshot'], SNAPSHOT_DEPTH = 3;
const trusted = new SavedWeakSet();

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));
}
/** @param {Set<unknown>} set @param {unknown} value */
const has = (set, value) => apply(setHas, set, [value]);
/** Adds `value`, and whether it was new. @param {Set<unknown>} set @param {unknown} value */
const add = (set, value) => !has(set, value) && !!apply(setAdd, set, [value]);
const newSet = () => /** @type {Set<unknown>} */ (construct(SavedSet, []));

/** The copy keeps sorted record keys; JSON keeps list order and every supported scalar. @param {string} json */
const contentId = (json) => `checkpoint-v${VERSION}-${sha256(json)}`;

/** @param {Snapshot} snapshot @param {(id: string) => boolean} hasBase */
function checkBase(snapshot, hasBase) {
  if (snapshot.stage === 2 && !hasBase(snapshot.base))
    refuse('snapshot.base', 'expected a stored Stage 1 checkpoint');
}

/** Trusts a store of these entries. Called only once a call's every read and check has passed.
 * @param {Entry[]} entries @returns {Store} */
function storeOf(entries) {
  const store = freeze({ version: VERSION, entries: freeze(entries) });
  apply(weakAdd, trusted, [store]);
  return /** @type {Store} */ (store);
}

/** A trusted store as it is, or the checked entries of a restored one, not yet trusted.
 * @param {unknown} initial @param {Reader} reader @returns {{ store: Store | null, entries: readonly Entry[] }} */
function restore(initial, reader) {
  if (initial !== null && typeof initial === 'object' && apply(weakHas, trusted, [initial])) {
    const store = /** @type {Store} */ (initial);
    return { store, entries: store.entries };
  }
  const data = reader.copy(initial, 'store');
  const list = own(data, 'entries');
  if (!recordWith(data, STORE) || own(data, 'version') !== VERSION || !isArray(list))
    refuse('store', 'expected a version 1 checkpoint store');
  const seen = newSet(), bases = newSet();
  /** @type {Entry[]} */ const entries = [];
  for (let index = 0; index < list.length; index++) {
    const entry = list[index], at = `store.entries[${index}]`;
    if (!recordWith(entry, ENTRY) || typeof own(entry, 'pinned') !== 'boolean') refuse(at, 'invalid checkpoint entry');
    const snapshot = checkSnapshot(own(entry, 'snapshot'), `${at}.snapshot`), id = own(entry, 'id');
    if (id !== contentId(canonical(snapshot))) refuse(at, 'checkpoint fingerprint mismatch');
    if (!add(seen, id)) refuse(at, 'duplicate checkpoint id');
    if (snapshot.stage === 1) add(bases, id);
    freezeTree(entry);
    put(entries, index, entry);
  }
  for (let i = 0; i < entries.length; i++) checkBase(entries[i].snapshot, (id) => has(bases, id));
  return { store: null, entries };
}

/** @param {{ store: Store | null, entries: readonly Entry[] }} got */
const trust = (got) => got.store ?? storeOf(/** @type {Entry[]} */ (got.entries));

/** @param {readonly Entry[]} entries @param {unknown} id @returns {number} */
function indexOf(entries, id) {
  for (let i = 0; i < entries.length; i++) if (entries[i].id === id) return i;
  return -1;
}

/** Start empty or restore a JSON round-trip. Every restored entry and base link is checked before use.
 * @param {unknown} [initial] @returns {Store}
 */
export function createCheckpointStore(initial = { version: VERSION, entries: [] }) {
  return trust(restore(initial, newReader()));
}

/** Save a detached snapshot. Saving the same content reuses its id and advances its recency while keeping its pin.
 * @param {Store} store @param {unknown} input @returns {{ store: Store, id: string }}
 */
export function saveCheckpoint(store, input) {
  const reader = newReader(), got = restore(store, reader), { entries } = got;
  // A snapshot sits at store.entries[i].snapshot when a store is read back, so it is read three levels down.
  const snapshot = checkSnapshot(reader.copy(input, 'snapshot', SNAPSHOT_DEPTH), 'snapshot');
  checkBase(snapshot, (key) => {
    const at = indexOf(entries, key);
    return at >= 0 && entries[at].snapshot.stage === 1;
  });
  const json = canonical(snapshot), id = contentId(json), at = indexOf(entries, id);
  /** @type {Entry[]} */ const next = [];
  if (at >= 0) {
    const existing = entries[at];
    if (canonical(existing.snapshot) !== json) refuse('snapshot', 'checkpoint fingerprint collision');
    if (at === entries.length - 1) return { store: trust(got), id };
    for (let i = 0; i < entries.length; i++) if (i !== at) put(next, next.length, entries[i]);
    put(next, next.length, existing);
    return { store: storeOf(next), id };
  }
  freezeTree(snapshot);
  for (let i = 0; i < entries.length; i++) put(next, i, entries[i]);
  put(next, entries.length, freeze({ id, pinned: false, snapshot }));
  // A store saved is one a call can read back from its JSON: within the same STEPS as createCheckpointStore spends.
  if (costOf({ version: VERSION, entries: next }) > STEPS)
    refuse('store', `a saved store must read back within ${STEPS} values`);
  return { store: storeOf(next), id };
}

/** Load by content id. Stage 2 snapshots reference their full Stage 1 base by id.
 * @param {Store} store @param {string} id @returns {Snapshot | null}
 */
export function loadCheckpoint(store, id) {
  const { entries } = restore(store, newReader()), at = indexOf(entries, id);
  return at < 0 ? null : entries[at].snapshot;
}

/** List immutable entries, newest save first. @param {Store} store @returns {readonly Entry[]} */
export function listCheckpoints(store) {
  const { entries } = restore(store, newReader());
  /** @type {Entry[]} */ const out = [];
  for (let i = entries.length - 1; i >= 0; i--) put(out, out.length, entries[i]);
  return freeze(out);
}

/** Return a store with the given pin state. @param {Store} store @param {string} id @param {boolean} [pinned] */
export function pinCheckpoint(store, id, pinned = true) {
  const got = restore(store, newReader()), { entries } = got, at = indexOf(entries, id);
  if (at < 0) refuse('id', 'unknown checkpoint');
  if (typeof pinned !== 'boolean') refuse('pinned', 'expected a boolean');
  const entry = entries[at];
  if (entry.pinned === pinned) return trust(got);
  /** @type {Entry[]} */ const next = [];
  for (let i = 0; i < entries.length; i++) {
    put(next, i, i === at ? freeze({ id: entry.id, pinned, snapshot: entry.snapshot }) : entries[i]);
  }
  return storeOf(next);
}

/** Keep pins, the latest Stage 1 snapshot per document, the newest `keep` entries and all retained bases.
 * @param {Store} store @param {number} [keep]
 */
export function pruneCheckpoints(store, keep = 0) {
  const got = restore(store, newReader()), { entries } = got;
  if (!isSafeInteger(keep) || keep < 0) refuse('keep', 'expected a nonnegative safe integer');
  const retained = newSet(), docs = newSet();
  let count = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    const { id, pinned, snapshot } = entries[i];
    if ((pinned || i >= entries.length - keep) && add(retained, id)) count++;
    if (snapshot.stage === 1 && add(docs, snapshot.docId) && add(retained, id)) count++;
    if (snapshot.stage === 2 && has(retained, id) && add(retained, snapshot.base)) count++;
  }
  if (count === entries.length) return trust(got);
  /** @type {Entry[]} */ const next = [];
  for (let i = 0; i < entries.length; i++) if (has(retained, entries[i].id)) put(next, next.length, entries[i]);
  return storeOf(next);
}
