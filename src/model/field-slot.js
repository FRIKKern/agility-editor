// One field's own place in the document's values. A step holds that alone, so Undo and Redo leave everything beside it
// as it is by then: another field under the same root may have been changed since, by the author or by the app.
import { isRecord } from './binding.js';

/** The value, or no `value` when there was none: then `from` is the first part of the path that was missing, and
 * `held` is the null or undefined that stood there instead.
 * @typedef {{ value?: unknown, from?: number, held?: null }} FieldSlot */

/** @param {Record<string, any>} doc @param {string[]} path @returns {FieldSlot} */
export function fieldSlot(doc, path) {
  let at = doc;
  for (let from = 0; from < path.length; from++) {
    if (!isRecord(at) || !Object.hasOwn(at, path[from])) return { from };
    const next = /** @type {any} */ (at[path[from]]);
    if (next == null && from < path.length - 1) return { from, held: next };
    at = next;
  }
  return { value: at };
}

/** `doc` with the field as `slot` has it. A parent the field's first value made goes along with it, unless something
 * else has been put there since. Where the path leads through anything but a record, `doc` stays as it is.
 * @param {Record<string, any>} doc @param {string[]} path @param {FieldSlot} slot @returns {Record<string, any>} */
export function withFieldSlot(doc, path, slot, at = 0) {
  const key = path[at], next = { ...doc }, has = Object.hasOwn(slot, 'value');
  if (at < path.length - 1) {
    const inner = Object.hasOwn(doc, key) ? doc[key] : undefined;
    if (inner == null ? !has : !isRecord(inner)) return doc;
    next[key] = withFieldSlot(inner ?? {}, path, slot, at + 1);
    if (has || at < (slot.from ?? 0) || Object.keys(next[key]).length) return next;
  } else if (has) {
    next[key] = structuredClone(slot.value);
    return next;
  }
  if (at === slot.from && Object.hasOwn(slot, 'held')) next[key] = slot.held;
  else delete next[key];
  return next;
}
