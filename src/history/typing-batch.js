import { isDataRecord } from '../model/intent.js';
import { HistoryError, PERSON } from './stack.js';

/** @typedef {ReturnType<typeof import('./stack.js').createStack>} Stack */
/** @typedef {import('./stack.js').Apply} Apply */
/** @typedef {{ sectionId: string, blockId: string, field: string, actor?: string,
 *   before: string, after: string }} TypingEdit */
/** @typedef {Required<TypingEdit> & { op: 'set-text' }} TypingOp */
/** @typedef {{ stack: Stack, apply: Apply, windowMs?: number, maxChars?: number, splitOnNewline?: boolean }} Options */

/** One read of each own property of a plain record, into a record with no prototype, or null. Every own property
 * must be data: no getter or proxy get trap runs, a missing key never reaches Object.prototype, and a trap that
 * throws refuses the value. @param {unknown} value @returns {Record<string | symbol, any> | null} */
function plainData(value) {
  try {
    if (!isDataRecord(value) || Array.isArray(value)) return null;
    /** @type {Record<string | symbol, any>} */ const data = Object.create(null);
    for (const key of Reflect.ownKeys(/** @type {object} */ (value))) {
      const entry = Object.getOwnPropertyDescriptor(value, key);
      if (!entry || !Object.hasOwn(entry, 'value')) return null;
      data[key] = entry.value;
    }
    return data;
  } catch {
    return null;
  }
}

/** @param {TypingEdit} edit @returns {TypingOp} */
function typingOp(edit) {
  const data = plainData(edit);
  if (!data) throw new TypeError('a typing edit must be a plain data object');
  const { sectionId, blockId, field, actor = PERSON, before, after } = data;
  if (![sectionId, blockId, field, actor].every((name) => typeof name === 'string' && name.trim()))
    throw new TypeError('a typing edit names its section, block, field and actor');
  if (typeof before !== 'string' || typeof after !== 'string')
    throw new TypeError('a typing edit needs before and after strings');
  return { op: 'set-text', sectionId, blockId, field, actor, before, after };
}

/** @param {TypingOp} a @param {TypingOp} b */
function sameTarget(a, b) {
  return a.sectionId === b.sectionId && a.blockId === b.blockId && a.field === b.field && a.actor === b.actor;
}

/** Trim the shared prefix and suffix to isolate the changed span in UTF-16 units.
 * @param {string} before @param {string} after
 */
function changedText(before, after) {
  let start = 0, endBefore = before.length, endAfter = after.length;
  while (start < endBefore && start < endAfter && before[start] === after[start]) start++;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  return [before.slice(start, endBefore), after.slice(start, endAfter)];
}

/**
 * Apply text changes immediately and record one net inverse per burst. Share a pure apply function with the stack.
 * For a `set-text` op, it replaces the named field's `before` with `after` and returns the reverse op as its inverse.
 * Pass nondecreasing millisecond timestamps to update(). The first edit past the idle window closes the prior burst.
 * The character limit measures the larger of the removed and inserted spans, both per edit and over the net burst.
 * A line break edit or an edit over the limit forms its own step. Call onBarrier() before arranging or changing
 * selection, and flush() before undoing or reading completed steps directly from the stack.
 * @param {Options} options
 */
export function createTypingBatcher(options) {
  const data = plainData(options);
  if (!data) throw new TypeError('typing options must be a plain data object');
  const { windowMs = 600, maxChars = 64, splitOnNewline = true, apply, stack } = data;
  if (!Number.isFinite(windowMs) || windowMs < 0) throw new RangeError('invalid typing window');
  if (!Number.isSafeInteger(maxChars) || maxChars < 0) throw new RangeError('invalid typing character limit');
  if (typeof splitOnNewline !== 'boolean') throw new TypeError('splitOnNewline must be a boolean');
  if (typeof apply !== 'function' || !['isOpen', 'begin', 'record', 'commit'].every((key) =>
    typeof stack?.[key] === 'function')) throw new TypeError('typing needs an apply function and a history stack');

  /** @type {TypingOp | null} */ let pending = null;
  let lastAt = -Infinity;

  function flush() {
    if (!pending) return null;
    stack.begin('Typed', { actor: pending.actor, text: true });
    stack.record({ ...pending, before: pending.after, after: pending.before });
    const step = stack.commit();
    pending = null;
    return step;
  }

  return {
    /** @param {any} section @param {TypingEdit} edit @param {number} now */
    update(section, edit, now) {
      if (!Number.isFinite(now) || now < lastAt) throw new RangeError('typing needs a nondecreasing timestamp');
      const op = typingOp(edit);
      if (stack.isOpen()) throw new HistoryError('typing needs a closed history gesture');

      const changed = changedText(op.before, op.after);
      const isolated = changed.some((text) => text.length > maxChars || (splitOnNewline && /[\r\n]/.test(text)));
      const continues = !isolated && pending && sameTarget(pending, op) && pending.after === op.before &&
        now - lastAt <= windowMs && changedText(pending.before, op.after).every((text) => text.length <= maxChars);
      if (op.before === op.after) {
        if (!continues) flush();
        return section;
      }

      const result = apply(section, op);
      const before = continues ? pending.before : op.before;
      if (!continues) flush();
      pending = before === op.after ? null : { ...op, before };
      lastAt = now;
      if (isolated) flush();
      return result.section;
    },
    flush,
    onBarrier: flush,
  };
}
