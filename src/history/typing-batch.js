// Typing coalesced into one undo step per burst. Options, edits and apply results are read as own data, once per
// public call, through typing-read.js: a missing key never reaches Object.prototype, no getter or proxy get trap
// runs, a trap that throws is a clean TypeError, never the trap's own error, and a read budget and depth cap bound
// what a call reads. A stack's methods are read once, as its own data, when the batcher is made, and called through
// the apply taken at load, so a page that later replaces a Number, String, Reflect or Array member, or a stack
// method, changes nothing.
import { HistoryError, PERSON } from './stack.js';
import { withReader } from './typing-read.js';

const call = Reflect.apply, construct = Reflect.construct, create = Object.create;
const isFinite = Number.isFinite, isSafeInteger = Number.isSafeInteger, SavedTypeError = TypeError;
const SavedRangeError = RangeError, slice = String.prototype.slice, trim = String.prototype.trim;
const METHODS = ['isOpen', 'begin', 'record', 'commit'];

/** @typedef {ReturnType<typeof import('./stack.js').createStack>} Stack */
/** @typedef {import('./stack.js').Apply} Apply */
/** @typedef {{ sectionId: string, blockId: string, field: string, actor?: string,
 *   before: string, after: string }} TypingEdit */
/** @typedef {Required<TypingEdit> & { op: 'set-text' }} TypingOp */
/** @typedef {{ stack: Stack, apply: Apply, windowMs?: number, maxChars?: number, splitOnNewline?: boolean }} Options */
/** @typedef {import('./typing-read.js').Copy} Copy */

/** What a call past the read budget gives: kept here, never handed out. */
const SPENT = create(null);

/** @param {string} message */
const typeError = (message) => construct(SavedTypeError, [message]);
/** @param {string} message */
const rangeError = (message) => construct(SavedRangeError, [message]);
/** @param {string} text @param {number} start @param {number} end */
const cut = (text, start, end) => call(slice, text, [start, end]);
/** @param {unknown} name */
const named = (name) => typeof name === 'string' && call(trim, name, []) !== '';

/** @param {Copy} data @returns {TypingOp} */
function typingOp(data) {
  const sectionId = data.sectionId, blockId = data.blockId, field = data.field;
  const actor = data.actor === undefined ? PERSON : data.actor, before = data.before, after = data.after;
  if (!named(sectionId) || !named(blockId) || !named(field) || !named(actor))
    throw typeError('a typing edit names its section, block, field and actor');
  if (typeof before !== 'string' || typeof after !== 'string')
    throw typeError('a typing edit needs before and after strings');
  return /** @type {TypingOp} */ ({ op: 'set-text', sectionId, blockId, field, actor, before, after });
}

/** @param {TypingOp} a @param {TypingOp} b */
function sameTarget(a, b) {
  return a.sectionId === b.sectionId && a.blockId === b.blockId && a.field === b.field && a.actor === b.actor;
}

/** Trim the shared prefix and suffix to isolate the changed span in UTF-16 units.
 * @param {string} before @param {string} after @returns {[string, string]} */
function changedText(before, after) {
  let start = 0, endBefore = before.length, endAfter = after.length;
  while (start < endBefore && start < endAfter && before[start] === after[start]) start++;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  return [cut(before, start, endBefore), cut(after, start, endAfter)];
}

/** Whether `text` holds a carriage return or a line feed. @param {string} text */
function hasBreak(text) {
  for (let i = 0; i < text.length; i++) if (text[i] === '\r' || text[i] === '\n') return true;
  return false;
}

/** @param {TypingOp} op @param {string} before @param {string} after @returns {TypingOp} */
const withText = (op, before, after) => ({ op: 'set-text', sectionId: op.sectionId, blockId: op.blockId,
  field: op.field, actor: op.actor, before, after });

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
  const made = withReader((read) => {
    const data = read.record(options, 0);
    if (!data) throw typeError('typing options must be a plain data object');
    const windowMs = data.windowMs === undefined ? 600 : data.windowMs;
    const maxChars = data.maxChars === undefined ? 64 : data.maxChars;
    const splitOnNewline = data.splitOnNewline === undefined ? true : data.splitOnNewline;
    const apply = data.apply, stack = data.stack;
    if (typeof windowMs !== 'number' || !isFinite(windowMs) || windowMs < 0) throw rangeError('invalid typing window');
    if (typeof maxChars !== 'number' || !isSafeInteger(maxChars) || maxChars < 0) {
      throw rangeError('invalid typing character limit');
    }
    if (typeof splitOnNewline !== 'boolean') throw typeError('splitOnNewline must be a boolean');
    /** @type {Record<string, Function>} */ const methods = create(null);
    let ready = typeof apply === 'function';
    for (let i = 0; ready && i < METHODS.length; i++) {
      const got = read.own(stack, METHODS[i], 1);
      ready = got.ok && typeof got.value === 'function';
      methods[METHODS[i]] = /** @type {Function} */ (got.value);
    }
    if (!ready) throw typeError('typing needs an apply function and a history stack');
    return { windowMs: /** @type {number} */ (windowMs), maxChars: /** @type {number} */ (maxChars),
      splitOnNewline, apply: /** @type {Apply} */ (apply), stack, methods };
  }, SPENT);
  if (made === SPENT) throw typeError('typing options must be a plain data object');
  const { windowMs, maxChars, splitOnNewline, apply, stack, methods } = made;
  const isOpen = methods.isOpen, begin = methods.begin, record = methods.record, commit = methods.commit;

  /** @type {TypingOp | null} */ let pending = null;
  let lastAt = -Infinity;

  function flush() {
    if (!pending) return null;
    call(begin, stack, ['Typed', { actor: pending.actor, text: true }]);
    call(record, stack, [withText(pending, pending.after, pending.before)]);
    const step = call(commit, stack, []);
    pending = null;
    return step;
  }

  /** @param {string} text */
  const over = (text) => text.length > maxChars;

  return {
    /** @template S @param {S} section @param {TypingEdit} edit @param {number} now @returns {S} */
    update(section, edit, now) {
      if (!isFinite(now) || now < lastAt) throw rangeError('typing needs a nondecreasing timestamp');
      const out = withReader((read) => {
        const data = read.record(edit, 0);
        if (!data) throw typeError('a typing edit must be a plain data object');
        const op = typingOp(data);
        if (call(isOpen, stack, [])) throw new HistoryError('typing needs a closed history gesture');

        const changed = changedText(op.before, op.after);
        let isolated = false;
        for (let i = 0; i < 2; i++) if (over(changed[i]) || (splitOnNewline && hasBreak(changed[i]))) isolated = true;
        let continues = !isolated && !!pending && sameTarget(pending, op) && pending.after === op.before &&
          now - lastAt <= windowMs;
        if (continues) {
          const net = changedText(pending.before, op.after);
          continues = !over(net[0]) && !over(net[1]);
        }
        if (op.before === op.after) {
          if (!continues) flush();
          return section;
        }

        // The result is read before the history or the clock moves, so a refused result changes neither.
        const result = call(apply, undefined, [section, op]), got = read.own(result, 'section', 0);
        const object = result === null || result === undefined || typeof result === 'object' ||
          typeof result === 'function';
        if (!got.ok && object) throw typeError('typing applies ops with a function that returns readable data');
        const before = continues ? pending.before : op.before;
        if (!continues) flush();
        pending = before === op.after ? null : withText(op, before, op.after);
        lastAt = now;
        if (isolated) flush();
        return /** @type {S} */ (got.value);
      }, SPENT);
      if (out === SPENT) throw typeError('a typing edit must be a plain data object');
      return /** @type {S} */ (out);
    },
    flush,
    onBarrier: flush,
  };
}
