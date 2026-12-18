// Seam 5 point 5. Reconcile accepted draft revisions and keep the newest attributed agent steps.
// The host supplies revisions from the draft history and uses the current revision as its write fence.
// Inputs are own enumerable data, each (object, key) read once per call; a getter, inherited key, hole or hostile
// proxy gives nothing. A snapshot past DEPTH or SIZE values, or with a function, symbol or unreadable part, is refused.

import { titleOf, UNDO_LIMIT } from '../history/labels.js';
import { PERSON } from '../history/stack.js';

/** @typedef {{ _rev: string, [key: string]: unknown }} Snapshot
 * @typedef {{ rev: string, prevRev: string, actor: string, label: string, before: Snapshot, after: Snapshot,
 *   fields: string[] }} Edit
 * @typedef {Edit & { humanRev: string | null }} Entry
 * @typedef {{ path: (string | number)[], current?: unknown, restored?: unknown }} Loss
 * @typedef {{ targetRev: string, ifRev: string }} Restore
 * @typedef {Restore & { lostHumanEdits: Loss[] }} RestoreOffer
 * @typedef {{ ok: false, reason: 'human-edit-after-agent', restoreOffer: RestoreOffer }} BlockedUndo
 * @typedef {{ ok: false, reason: 'nothing-to-undo' }} EmptyUndo
 * @typedef {({ ok: true } & Restore) | BlockedUndo | EmptyUndo} UndoPreview
 * @typedef {{ ok: false, reason: 'stale-revision' }} StaleRevision
 * @typedef {{ ok: true } | StaleRevision} AcceptedWrite */

const SavedMap = Map, SavedSet = Set, apply = Reflect.apply, ownKeys = Reflect.ownKeys, clone = structuredClone;
const { get: mapGet, set: mapSet, has: mapHas } = Map.prototype, { has: setHas, add: setAdd } = Set.prototype;
const { pop, shift } = Array.prototype, trim = String.prototype.trim, isArray = Array.isArray;
const { getOwnPropertyDescriptor: describe, defineProperty, hasOwn, create, assign, keys: keysOf } = Object;
const isInteger = Number.isInteger, NONE = Symbol('none'), KEYS = Symbol('keys'), DEPTH = 512, SIZE = 1 << 20;

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && apply(trim, value, []) !== '';
const isObject = (value) => value !== null && typeof value === 'object';
// A record among the copies.
const object = (value) => isObject(value) && !isArray(value);
const own = (value, key) => object(value) && hasOwn(value, key) ? value[key] : undefined;

// A revoked proxy is no list and has no keys.
function isList(value) { try { return isArray(value); } catch { return false; } }
function keysIn(value) { try { return ownKeys(value); } catch { return null; } }

// Defines a key past any setter, with a null-prototype descriptor.
function put(on, key, value) {
  defineProperty(on, key, assign(create(null), { value, enumerable: true, writable: true, configurable: true }));
}

// One call's reads: `field` an own enumerable data value (a list's with `list`), `data` a copy of a record (a list
// with `list`) or null, a value shared at one depth copied once and counted in SIZE each time it is met.
function reader() {
  const reads = new SavedMap(), copies = new SavedMap();
  function once(map, value, key, take) {
    let seen = apply(mapGet, map, [value]);
    if (seen === undefined) apply(mapSet, map, [value, seen = new SavedMap()]);
    if (!apply(mapHas, seen, [key])) apply(mapSet, seen, [key, take()]);
    return apply(mapGet, seen, [key]);
  }
  const read = (value, key, any = false) => once(reads, value, key, () => {
    try {
      const entry = describe(value, key);
      if (entry !== undefined && (any || entry.enumerable === true) && hasOwn(entry, 'value')) return entry.value;
    } catch {}
    return NONE;
  });
  function field(value, key, list = false) {
    const found = isObject(value) && (list || !isList(value)) ? read(value, key) : NONE;
    return found === NONE ? undefined : found;
  }
  const copy = (value, depth) => typeof value === 'function' || typeof value === 'symbol' ? null
    : !isObject(value) ? [value, 1] : once(copies, value, depth, () => {
      const list = isList(value), names = list ? null : once(reads, value, KEYS, () => keysIn(value));
      const n = list ? read(value, 'length', true) : names ? names.length : NONE;
      let out = depth < DEPTH && typeof n === 'number' && isInteger(n) && n >= 0 && n <= 65535 ? list ? [] : {} : null;
      let size = 1;
      for (let i = 0; out && i < n; i++) {
        const key = list ? '' + i : names[i], found = typeof key === 'string' ? read(value, key) : NONE;
        if (!list && found === NONE) continue;
        const item = copy(found === NONE ? undefined : found, depth + 1);
        if (!item || (size += item[1]) > SIZE) out = null;
        else put(out, list ? i : key, item[0]);
      }
      return out && [out, size];
    });
  const data = (value, list = false) => isObject(value) && isList(value) === list ? copy(value, 0)?.[0] : null;
  function pick(value, ...keys) {
    const out = create(null);
    for (let i = 0; i < keys.length; i++) out[keys[i]] = field(value, keys[i]);
    return out;
  }
  return { field, data, pick };
}

// Compare JSON values (copies, so no holes) independently of the order in which object keys arrived.
function equal(a, b) {
  if (a === b) return true;
  if (!isObject(a) || !isObject(b) || isArray(a) !== isArray(b)) return false;
  const keys = keysOf(a);
  if (keys.length !== keysOf(b).length) return false;
  for (let i = 0; i < keys.length; i++) if (!hasOwn(b, keys[i]) || !equal(a[keys[i]], b[keys[i]])) return false;
  return true;
}

/**
 * A loss is a current value that differs from both the agent's result and the restore target. Report nested fields
 * when the agent and human revisions share a structure. Report a list with different lengths at the list path.
 * An omitted current or restored value marks an absent field. All three are copies. @param {Loss[]} losses
 */
function collectLosses(target, agent, current, losses, path = []) {
  const at = (key) => { const out = clone(path); put(out, path.length, key); return out; };
  if (object(agent) && object(current)) {
    const keys = keysOf(current), more = keysOf(agent);
    for (let i = 0; i < more.length; i++) if (!hasOwn(current, more[i])) put(keys, keys.length, more[i]);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (path.length || key !== '_rev') collectLosses(own(target, key), own(agent, key), own(current, key), losses,
        at(key));
    }
  } else if (isArray(agent) && isArray(current) && agent.length === current.length
    && (!isArray(target) || target.length === current.length)) {
    for (let i = 0; i < current.length; i++) {
      collectLosses(isArray(target) ? target[i] : undefined, agent[i], current[i], losses, at(i));
    }
  } else if (!equal(current, agent) && !equal(current, target)) {
    put(losses, losses.length,
      { path, ...(current !== undefined && { current }), ...(target !== undefined && { restored: target }) });
  }
}

/**
 * A draft's revision and its agent Undo steps. Feed every accepted revision to record(), including revisions from
 * history's PERSON actor. Every other actor is a token name. The input snapshots and history are detached on read.
 * @param {Snapshot} initial A JSON snapshot carrying a nonempty _rev.
 */
export function createAgentSync(initial) {
  const root = reader(), start = named(root.field(initial, '_rev')) ? root.data(initial) : null;
  if (!object(start)) throw new TypeError('The starting snapshot needs a revision');

  let current = start;
  const seenRevs = new SavedSet();
  apply(setAdd, seenRevs, [current._rev]);
  /** @type {Entry[]} */ const entries = [];
  /** The last human revision still represented in the current contents. @type {string | null} */
  let humanRev = null;

  const fresh = (rev) => named(rev) && !apply(setHas, seenRevs, [rev]);
  const stale = () => /** @type {StaleRevision} */ ({ ok: false, reason: 'stale-revision' });
  const last = () => entries.length ? entries[entries.length - 1] : undefined;

  /** @returns {UndoPreview} */
  function previewUndo() {
    const entry = last();
    if (!entry) return { ok: false, reason: 'nothing-to-undo' };
    const fence = { targetRev: entry.prevRev, ifRev: current._rev };
    if (entry.humanRev === humanRev) return { ok: true, ...fence };

    /** @type {Loss[]} */ const losses = [];
    collectLosses(entry.before, entry.after, current, losses);
    return {
      ok: false, reason: 'human-edit-after-agent',
      restoreOffer: { ...fence, lostHumanEdits: clone(losses) },
    };
  }

  /** @param {Entry} entry @param {string} rev @returns {{ ok: true }} */
  function take(entry, rev) {
    current = { ...entry.before, _rev: rev };
    apply(setAdd, seenRevs, [rev]);
    humanRev = entry.humanRev;
    apply(pop, entries, []);
    return { ok: true };
  }

  return {
    get rev() { return current._rev; },
    get snapshot() { return clone(current); },
    title() { return titleOf('undo', last()?.actor ?? ''); },
    steps() {
      const out = [];
      for (let i = entries.length - 1; i >= 0; i--) {
        const { rev, prevRev, actor, label, fields } = entries[i];
        put(out, out.length, { rev, prevRev, actor, label: actor, editLabel: label, fields: clone(fields) });
      }
      return out;
    },

    /**
     * Record one accepted edit. An agent revision contributes one step, regardless of how many fields changed.
     * Field names are source metadata. The actual restore preview comes from the snapshots.
     * @param {Edit} edit @returns {AcceptedWrite | { ok: false, reason: 'invalid-edit' }}
     */
    record(edit) {
      if (!edit) return { ok: false, reason: 'invalid-edit' };
      const r = reader(), { rev, prevRev, actor, label, before, after, fields } =
        r.pick(edit, 'rev', 'prevRev', 'actor', 'label', 'before', 'after', 'fields');
      if (prevRev !== current._rev || !fresh(rev) || r.field(before, '_rev', true) !== prevRev
        || r.field(after, '_rev', true) !== rev) return stale();
      const old = r.data(before), next = r.data(after), names = r.data(fields, true);
      let valid = object(old) && object(next) && named(actor) && typeof label === 'string' && isArray(names);
      for (let i = 0; valid && i < names.length; i++) valid = named(names[i]);
      if (!valid || !equal(old, current)) return { ok: false, reason: 'invalid-edit' };

      if (actor === PERSON) humanRev = rev;
      else {
        const entry = { rev, prevRev, actor, label, before: current, after: next, fields: names, humanRev };
        put(entries, entries.length, entry);
        if (entries.length > UNDO_LIMIT) apply(shift, entries, []);
      }
      current = next;
      apply(setAdd, seenRevs, [rev]);
      return { ok: true };
    },

    /** Preview before submitting a write. A blocked Undo returns a fenced offer for explicit confirmation. */
    previewUndo,

    /**
     * Complete an accepted Undo. Use the fence from previewUndo() and the fresh revision returned by the host.
     * @param {{ ifRev: string, rev: string }} write @returns {AcceptedWrite | BlockedUndo | EmptyUndo}
     */
    undo(write) {
      const { ifRev, rev } = reader().pick(write, 'ifRev', 'rev');
      if (ifRev !== current._rev) return stale();
      const preview = previewUndo();
      if (preview.ok === false) return preview;
      return fresh(rev) ? take(last(), rev) : stale();
    },

    /**
     * Complete an accepted restore after confirmation. The same target and fence must still be available.
     * @param {Restore & { rev: string }} write
     * @returns {AcceptedWrite | { ok: false, reason: 'restore-unavailable' }}
     */
    applyRestore(write) {
      const { targetRev, ifRev, rev } = reader().pick(write, 'targetRev', 'ifRev', 'rev');
      if (ifRev !== current._rev || !fresh(rev)) return stale();
      const entry = last();
      if (!entry || entry.prevRev !== targetRev || entry.humanRev === humanRev)
        return { ok: false, reason: 'restore-unavailable' };
      return take(entry, rev);
    },
  };
}
