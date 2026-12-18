// The draft side of the two-client trace merge (M6). Relations have identities: `unrelate` removes the one named in
// its own view, `relate` with `at` goes after the nearest relation before it there that still stands. A replaced
// place, pin, variant or site styles comes back as it stood after it was applied.
// Drafts and ops are read by own enumerable data: no getter, inherited field or array method gives a value, a trap
// reads as none, a restore meeting an accessor, cycle or trap is null. Built-ins are taken at load.

import { isPinned } from '../model/place.js';
import { OpRefused } from '../ops/place.js';
import { mergeTraces } from './trace-merge.js';

/** @typedef {{ _rev: string, sections: import('../model/types.js').Section[] }} Draft */

const GLOBAL = globalThis, apply = GLOBAL.Reflect.apply, construct = GLOBAL.Reflect.construct;
const { getOwnPropertyDescriptor: describe, ownKeys, defineProperty: define } = GLOBAL.Reflect;
const hasOwn = GLOBAL.Object.hasOwn, isArray = GLOBAL.Array.isArray, isSafe = GLOBAL.Number.isSafeInteger;
const SavedMap = GLOBAL.Map, SavedString = GLOBAL.String, { get, set, has, forEach } = SavedMap.prototype;
const FAIL = GLOBAL.Symbol('fail'), LIST = GLOBAL.Symbol('list');

const fresh = () => construct(SavedMap, []), fn = (f, ...args) => apply(f, undefined, args);
const on = (f, self, ...args) => apply(f, self, args);
const is = (v) => v !== null && typeof v === 'object';
const list = (v) => { try { return fn(isArray, v); } catch { return false; } };
const isObject = (v) => is(v) && !list(v);
const safe = (n) => fn(isSafe, n);
const inRange = (n, size) => safe(n) && n >= 0 && n < size;
const own = (o, key) => fn(describe, o, key);
const holds = (d) => fn(hasOwn, d, 'value');
const put = (o, key, value) =>
  fn(define, o, key, { __proto__: null, value, writable: true, enumerable: true, configurable: true });
/** Own enumerable data; FAIL for an accessor. */
function data(o, key) {
  const d = own(o, key);
  if (d === undefined || d.enumerable !== true) return undefined;
  if (!holds(d)) throw FAIL;
  return d.value;
}

/** A dense list's items: canonical indexes below an own safe length, enumerable data; else FAIL. */
function items(v) {
  if (!list(v)) throw FAIL;
  const size = own(v, 'length'), keys = fn(ownKeys, v), out = [];
  const length = size !== undefined && holds(size) ? size.value : -1;
  if (!safe(length) || length < 0 || length > 0xffffffff || keys.length !== length + 1) throw FAIL;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], at = typeof key === 'string' ? +key : -1;
    if (key === 'length') continue;
    if (!safe(at) || at < 0 || at >= length || fn(SavedString, at) !== key) throw FAIL;
    const d = own(v, key);
    if (d.enumerable !== true || !holds(d)) throw FAIL;
    put(out, at, d.value);
  }
  return out;
}

/** Own data at `key`, or LIST items; a trap or accessor reads as none. */
function read(v, key) {
  try {
    return key === LIST ? items(v) : is(v) ? data(v, key) : undefined;
  } catch {
    return key === LIST ? [] : undefined;
  }
}

/** Own-data copy, shared objects once per call; FAIL on an accessor, cycle, sparse list, function, symbol.
 * @param {unknown} v @param {Map<unknown, unknown>} [memo] @returns {any} */
function copy(v, memo = fresh()) {
  if (typeof v === 'function' || typeof v === 'symbol' || (typeof v === 'undefined' && v !== undefined)) throw FAIL;
  if (!is(v)) return v;
  const done = on(get, memo, v);
  if (done === FAIL) throw FAIL;
  if (done !== undefined) return done;
  on(set, memo, v, FAIL);
  let out;
  if (list(v)) {
    const all = items(v);
    out = [];
    for (let i = 0; i < all.length; i++) put(out, i, copy(all[i], memo));
  } else out = fields(v, () => true, memo);
  on(set, memo, v, out);
  return out;
}
function fields(o, keep, memo) {
  const keys = fn(ownKeys, o), out = {};
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], d = typeof key === 'string' && keep(key) ? own(o, key) : undefined;
    if (d !== undefined && d.enumerable === true) put(out, key, copy(data(o, key), memo));
  }
  return out;
}

/** No toPrimitive runs. */
const text = (v) => (typeof v === 'undefined' && v !== undefined) || typeof v === 'symbol' ? typeof v
  : typeof v === 'function' || is(v) ? 'an object' : fn(SavedString, v);
const indexOf = (all, x) => {
  for (let k = 0; k < all.length; k++) if (all[k] === x) return k;
  return -1;
};
const sectionOf = (doc, id) => {
  const all = read(read(doc, 'sections'), LIST);
  for (let i = 0; i < all.length; i++) if (isObject(all[i]) && read(all[i], 'id') === id) return all[i];
  return undefined;
};
const frameOf = (s, key) => read(read(read(s, 'layout'), 'frames'), key);
const pinned = (frame) => isPinned(copy(frame));
const opWith = (op, key, n) => { const now = copy(op); put(now, key, n); return now; };

/** Relation identities through one merge: a new document holds the last relate's or unrelate's change. */
function relationIds(base) {
  const start = fresh(), all = read(read(base, 'sections'), LIST);
  for (let i = 0; i < all.length; i++) {
    const id = read(all[i], 'id'), ids = [], size = read(read(read(all[i], 'layout'), 'relations'), LIST).length;
    for (let k = 0; k < size; k++) put(ids, k, {});
    if (isObject(all[i]) && !on(has, start, id)) on(set, start, id, ids);
  }
  let last = { doc: base, ids: start, change: undefined };
  return {
    see(doc, section) {
      let ids = doc === base ? start : last.ids;
      const { change } = last;
      if (doc !== base && doc !== last.doc && change) {
        const old = on(get, ids, change.section) ?? [], now = [], next = fresh();
        for (let k = 0; k <= old.length; k++) {
          if (k === change.at && change.id) put(now, now.length, change.id);
          if (k < old.length && !(k === change.at && !change.id)) put(now, now.length, old[k]);
        }
        on(forEach, ids, (v, k) => on(set, next, k, v));
        on(set, (ids = next), change.section, now);
      }
      last = { doc, ids, change: undefined };
      return on(get, ids, section) ?? [];
    },
    will(change) { last.change = change; },
  };
}

/** @param {Draft} base @returns {import('./trace-merge.js').Domain<Draft>} */
const draftDomain = (base) => {
  const tracker = relationIds(base);
  return {
    intent(view, op) {
      const section = read(op, 'section'), verb = read(op, 'op'), ids = tracker.see(view, section);
      if (verb === 'relate') {
        const id = {}, at = read(op, 'at') ?? ids.length, left = [];
        if (!inRange(at, ids.length + 1)) return undefined;
        tracker.will({ section, at, id });
        for (let k = 0; k < at; k++) put(left, k, ids[k]);
        return { id, left };
      }
      const index = read(op, 'index');
      if (verb !== 'unrelate' || !inRange(index, ids.length)) return undefined;
      tracker.will({ section, at: index });
      return ids[index];
    },

    rewrite(doc, op, intent) {
      const section = read(op, 'section'), verb = read(op, 'op'), ids = tracker.see(doc, section);
      if (verb === 'relate') {
        const given = read(op, 'at'), why = `${text(given)} was not a place in its own relation list`;
        if (!isObject(intent)) throw new OpRefused('index', why);
        const left = read(read(intent, 'left'), LIST);
        let at = 0;
        for (let k = left.length - 1; k >= 0 && !at; k -= 1) at = indexOf(ids, left[k]) + 1;
        tracker.will({ section, at: given === undefined ? ids.length : at, id: read(intent, 'id') });
        return given === undefined ? op : opWith(op, 'at', at);
      }
      if (verb !== 'unrelate') return op;
      const why = `${text(read(op, 'index'))} named no relation in its own view`;
      if (!isObject(intent)) throw new OpRefused('index', why);
      const index = indexOf(ids, intent);
      if (index < 0) return null;
      tracker.will({ section, at: index });
      return opWith(op, 'index', index);
    },

    derived(doc, op) {
      try {
        const frame = frameOf(sectionOf(doc, read(op, 'section')), read(op, 'frame'));
        return isObject(frame) && !pinned(frame);
      } catch {
        return false;
      }
    },

    restore(op, after, final) {
      try {
        const verb = read(op, 'op'), section = read(op, 'section'), frame = read(op, 'frame'), id = read(op, 'id');
        const then = sectionOf(after, section), now = sectionOf(final, section);
        if (!then || !now) return null;
        if (verb === 'set-section-variant') return { op: verb, section, variant: read(then, 'variant') ?? null };
        const styles = read(then, 'siteStyles') ?? null;
        if (verb === 'set-site-styles') return { op: verb, section, siteStyles: copy(styles) };
        if (verb !== 'place' && verb !== 'pin-frame') return copy(op);
        const old = frameOf(then, frame), source = read(old, 'places'), blocks = read(read(now, 'blocks'), LIST);
        const present = fresh();
        for (let k = 0; k < blocks.length; k++) on(set, present, read(blocks[k], 'id'), true);
        const places = isObject(source) ? fields(source, (key) => on(has, present, key), fresh()) : null;
        if (verb === 'pin-frame') return { op: verb, section, frame, pin: copy(read(old, 'pin') ?? null), places };
        if (read(op, 'area') === null) {
          const placed = on(has, present, id) && read(read(frameOf(now, frame), 'places'), id);
          return placed ? { op: verb, section, frame, id, area: null } : null;
        }
        const place = read(places, id);
        if (!place) return null;
        const out = { op: verb, section, frame, id, area: read(place, 'area'), z: read(place, 'z') ?? null,
          focal: read(place, 'focal') ?? null };
        if (!pinned(frameOf(now, frame))) put(out, 'derived', places);
        return out;
      } catch {
        return null;
      }
    },
  };
};

/** mergeTraces over page drafts. `step(draft, op)` applies one user op and refuses one that leaves an invalid draft.
 * @param {Draft} base @param {unknown} traces @param {(draft: Draft, op: Record<string, any>) => Draft} step */
export function mergeDraftTraces(base, traces, step) {
  return mergeTraces(base, traces, step, draftDomain(base));
}
