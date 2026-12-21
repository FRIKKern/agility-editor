// What undoing a field migration keeps: each value the migration did not change stays as the caller left it,
// and a value it did change goes back only when the caller has not touched it since. Works on copies only.
import { addTo, append, inSet, isObject, isRecord, newSet, own, put, refuse } from './field-migrate-read.js';

const isArray = Array.isArray, ownKeys = Reflect.ownKeys;

/** @typedef {import('./field-migrate-read.js').Reader} Reader */

/** An envelope with exactly `names` as own data keys, every key described once, as a record of their values.
 * @param {Reader} r @param {unknown} value @param {string[]} names */
function envelope(r, value, names) {
  if (!isObject(value)) refuse('migration-inverse', 'inverse');
  const keys = r.keys('migration-inverse', value), out = { __proto__: null };
  for (let i = 0; i < keys.length; i++) r.read('migration-inverse', value, keys[i]);
  if (keys.length !== names.length) refuse('migration-inverse', 'inverse');
  for (let i = 0; i < names.length; i++) {
    if (r.find(keys, names[i]) < 0) refuse('migration-inverse', 'inverse');
    put(out, names[i], r.read('migration-inverse', value, names[i]));
  }
  return out;
}

/** An inverse's saved states, each document and surface map copied from depth 0, as a migration copied them.
 * @param {Reader} r @param {unknown} payload */
export function savedStates(r, payload) {
  const names = ['before', 'after'], halves = envelope(r, payload, names), out = { __proto__: null };
  for (let i = 0; i < names.length; i++) {
    const half = names[i];
    const parts = envelope(r, halves[half], ['doc', 'surfaces']);
    put(out, half, { __proto__: null, doc: r.copy(parts.doc, `inverse.${half}.doc`),
      surfaces: r.copy(parts.surfaces, `inverse.${half}.surfaces`) });
  }
  return out;
}

/** @param {Reader} r @param {unknown} before @param {unknown} after @param {unknown} live @param {string} path
 * @returns {unknown} */
export function restore(r, before, after, live, path) {
  if (r.same(before, after)) return live;
  if (r.same(live, after)) return before;
  if (isArray(before) && isArray(after) && isArray(live) && before.length === after.length) {
    let kept = true;
    for (let i = 0; kept && i < after.length; i++) {
      r.charge(1);
      const id = own(after[i], 'id');
      kept = !!id && i < live.length && id === own(live[i], 'id');
    }
    if (kept) {
      const out = [];
      for (let i = 0; i < live.length; i++) {
        append(out, i < after.length ? restore(r, before[i], after[i], live[i], `${path}[${i}]`) : live[i]);
      }
      return out;
    }
  }
  if (!isRecord(before) || !isRecord(after) || !isRecord(live)) refuse('migration-conflict', path);
  const out = { __proto__: null }, seen = newSet(), all = [ownKeys(before), ownKeys(after), ownKeys(live)];
  for (let k = 0; k < 3; k++) {
    r.charge(all[k].length);
    for (let i = 0; i < all[k].length; i++) {
      const key = /** @type {string} */ (all[k][i]);
      if (inSet(seen, key)) continue;
      addTo(seen, key);
      const value = restore(r, own(before, key), own(after, key), own(live, key), `${path}.${key}`);
      if (value !== undefined) put(out, key, value);
    }
  }
  return out;
}

