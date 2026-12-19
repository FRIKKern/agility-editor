// What undoing a field migration keeps: each value the migration did not change stays as the caller left it,
// and a value it did change goes back only when the caller has not touched it since. Works on copies only.
import { addTo, append, inSet, isRecord, newSet, own, put, refuse } from './field-migrate-read.js';

const isArray = Array.isArray, ownKeys = Reflect.ownKeys;

/** @typedef {import('./field-migrate-read.js').Reader} Reader */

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

