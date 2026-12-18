// One undo step from many ops: a transaction, a batch staged for one, and typing coalesced into runs. What callers
// pass is read as own data (own-read.js): a stack's methods are read once, as its own data, and never looked up
// again; an apply result and an undo step are read by their own data, so no getter or proxy trap result reaches the
// history and a key the value lacks never comes from Object.prototype. What a trap makes unreadable is refused as a
// HistoryError. The built-ins it leans on are taken at load and called through apply, and staged ops are kept by
// definition, so a page that later replaces a Reflect, Number or Array member, or plants an index setter on
// Array.prototype, changes nothing. An op the caller's apply refuses throws its own error, as stack.gesture does.
import { copySel } from './select.js';
import { UNREADABLE, ownRecord } from './own-read.js';
import { HistoryError, PERSON, optionsOf, selectionOf } from './stack.js';

const { apply: call, construct, defineProperty: define } = Reflect;
const { isFinite } = Number, SavedRangeError = RangeError;

/** @typedef {ReturnType<typeof import('./stack.js').createStack>} Stack */
/** @typedef {Parameters<Stack['gesture']>[3]} GestureOptions */
/** @typedef {import('./stack.js').Apply} Apply */
/** @typedef {import('./select.js').Selection} Selection */
/** @typedef {{ blockId: string, field: string, at: number, actor?: string, label?: string,
 *   selection?: Selection | null }} TypingEdit */
/** @typedef {{ blockId: string, field: string, at: number, actor: string,
 *   selection: Selection | null | undefined }} Run */

/** A fresh HistoryError, built through the construct taken at load. @param {string} message */
const refusal = (message) => construct(HistoryError, [message]);
/** @param {string} message */
const outOfRange = (message) => construct(SavedRangeError, [message]);
/** @param {unknown} value */
const finite = (value) => call(isFinite, undefined, [value]);

/**
 * The named methods of a stack, each read once as its own data, or a HistoryError. A getter, a proxy trap, a
 * method that is not a function or one only a prototype lends refuses the stack.
 * @template {keyof Stack} K @param {unknown} stack @param {K[]} names @returns {Pick<Stack, K>}
 */
function methodsOf(stack, names) {
  const data = ownRecord(stack ?? null);
  if (data === UNREADABLE) throw refusal('a batch needs a history stack');
  /** @type {Record<string, unknown>} */ const methods = { __proto__: null };
  for (let i = 0; i < names.length; i++) {
    const name = names[i], method = data[name];
    if (typeof method !== 'function') throw refusal('a batch needs a history stack');
    methods[name] = method;
  }
  return /** @type {Pick<Stack, K>} */ (/** @type {unknown} */ (methods));
}

/**
 * Apply ops in order as one undo step. The stack's pure apply function keeps the input section and both history
 * sides intact if an op throws.
 * @param {Stack} stack
 * @param {any} section
 * @param {string} label
 * @param {any[]} ops
 * @param {GestureOptions} [options]
 */
export function runTransaction(stack, section, label, ops, options) {
  const { gesture } = methodsOf(stack, ['gesture']);
  return call(gesture, stack, [section, label, ops, options]);
}

/**
 * Stage ops for one transaction against a section. Commit consumes the batch, including on refusal.
 * @param {Stack} stack
 * @param {any} section
 * @param {string} label
 * @param {GestureOptions} [options]
 */
export function createBatch(stack, section, label, options) {
  const { gesture } = methodsOf(stack, ['gesture']);
  /** @type {any[]} */ const ops = [];
  let closed = false;
  const batch = {
    add(/** @type {any} */ op) {
      if (closed) throw refusal('the batch is closed');
      // Defined, not pushed: an index setter on Array.prototype never runs.
      call(define, undefined, [ops, ops.length, { __proto__: null, value: op, writable: true, enumerable: true,
        configurable: true }]);
      return batch;
    },
    commit() {
      if (closed) throw refusal('the batch is closed');
      closed = true;
      return call(gesture, stack, [section, label, ops, options]);
    },
  };
  return batch;
}

/**
 * Apply typing updates immediately while recording their inverses on one open stack gesture.
 * Supply the stack's pure apply function and an explicit timestamp in milliseconds per update.
 * The window measures idle time between edits. Use select(), undo() and redo() here during typing,
 * or call flush() before taking another gesture or reading the completed history directly.
 * Options and edits are read as own data: Object.prototype never supplies one of their keys, and no getter runs.
 * @param {Stack} stack
 * @param {{ apply: Apply, windowMs?: number }} options
 */
export function coalesceTyping(stack, options) {
  const { apply, windowMs = 500 } = optionsOf(options, 'typing');
  if (typeof apply !== 'function') throw refusal('typing applies ops with a function');
  if (!finite(windowMs) || windowMs < 0) throw outOfRange('invalid typing window');
  const { begin, commit, isOpen, record, redo, select, undo } =
    methodsOf(stack, ['begin', 'commit', 'isOpen', 'record', 'redo', 'select', 'undo']);

  /** @type {Run | null} */ let run = null;
  /** @type {Selection | null | undefined} */ let selection;

  function flush() {
    if (!run) return null;
    const step = call(commit, stack, [{ __proto__: null, selection: run.selection }]);
    run = null;
    return step;
  }

  /** @param {Stack['undo']} side @param {any} section */
  function take(side, section) {
    flush();
    const result = call(side, stack, [section]);
    if (result === null || result === undefined) return result;
    const data = ownRecord(result);
    if (data === UNREADABLE) throw refusal('an undo step needs readable data');
    if (data.selection !== undefined) selection = copySel(/** @type {Selection | null} */ (data.selection));
    return result;
  }

  return {
    /**
     * Returns the new section. Failed updates leave the open run and the previous section intact.
     * @param {any} section
     * @param {any} op
     * @param {TypingEdit} edit
     */
    update(section, op, edit) {
      const { blockId, field, at, actor = PERSON, label = 'Typed', selection: selected } =
        optionsOf(edit, 'a typing edit');
      if (!finite(at)) throw outOfRange('typing needs a finite timestamp');
      if (typeof label !== 'string' || typeof actor !== 'string' || !actor)
        throw refusal('a step has a string label and names its actor');
      if (call(isOpen, stack, []) !== (run !== null)) throw refusal('typing needs control of the open gesture');

      const nextSelection = selected === undefined ? selection : selectionOf(selected);
      const continues = run !== null && run.blockId === blockId && run.field === field && run.actor === actor &&
        sameSelection(run.selection, nextSelection) && at >= run.at && at - run.at < windowMs;
      const result = ownRecord(call(apply, undefined, [section, op]) ?? null);
      if (result === UNREADABLE) throw refusal('typing applies ops with a function that returns readable data');

      if (!continues) {
        flush();
        call(begin, stack, [label, { __proto__: null, actor, selection: nextSelection, text: true }]);
      }
      call(record, stack, [result.inverse]);
      selection = nextSelection;
      run = /** @type {Run} */ ({ __proto__: null, blockId, field, actor, at, selection });
      return /** @type {any} */ (result.section);
    },
    flush,
    select(/** @type {Selection | null} */ next) {
      const snapshot = selectionOf(next);
      if (run && !sameSelection(run.selection, snapshot)) flush();
      call(select, stack, [snapshot]);
      selection = snapshot;
    },
    undo(/** @type {any} */ section) { return take(undo, section); },
    redo(/** @type {any} */ section) { return take(redo, section); },
  };
}

/** Two copied selections (select.js, own-read.js), compared by index: no Array.prototype member runs.
 * @param {Run['selection']} a @param {Run['selection']} b */
function sameSelection(a, b) {
  if (a === b) return true;
  if (!a || !b || a.section !== b.section || a.ids.length !== b.ids.length) return false;
  for (let i = 0; i < a.ids.length; i++) if (a.ids[i] !== b.ids[i]) return false;
  return true;
}
