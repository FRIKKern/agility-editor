import { copySel } from './select.js';
import { HistoryError, PERSON, optionsOf, selectionOf } from './stack.js';

/** @typedef {ReturnType<typeof import('./stack.js').createStack>} Stack */
/** @typedef {Parameters<Stack['gesture']>[3]} GestureOptions */
/** @typedef {import('./stack.js').Apply} Apply */
/** @typedef {import('./select.js').Selection} Selection */
/** @typedef {{ blockId: string, field: string, at: number, actor?: string, label?: string,
 *   selection?: Selection | null }} TypingEdit */
/** @typedef {{ blockId: string, field: string, at: number, actor: string,
 *   selection: Selection | null | undefined }} Run */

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
  return stack.gesture(section, label, ops, options);
}

/**
 * Stage ops for one transaction against a section. Commit consumes the batch, including on refusal.
 * @param {Stack} stack
 * @param {any} section
 * @param {string} label
 * @param {GestureOptions} [options]
 */
export function createBatch(stack, section, label, options) {
  const ops = [];
  let closed = false;
  const batch = {
    add(/** @type {any} */ op) {
      if (closed) throw new HistoryError('the batch is closed');
      ops.push(op);
      return batch;
    },
    commit() {
      if (closed) throw new HistoryError('the batch is closed');
      closed = true;
      return runTransaction(stack, section, label, ops, options);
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
  if (typeof apply !== 'function') throw new HistoryError('typing applies ops with a function');
  if (!Number.isFinite(windowMs) || windowMs < 0) throw new RangeError('invalid typing window');

  /** @type {Run | null} */ let run = null;
  /** @type {Selection | null | undefined} */ let selection;

  function flush() {
    if (!run) return null;
    const step = stack.commit({ selection: run.selection });
    run = null;
    return step;
  }

  /** @param {'undo' | 'redo'} side @param {any} section */
  function take(side, section) {
    flush();
    const result = stack[side](section);
    if (result?.selection !== undefined) selection = copySel(result.selection);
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
      if (!Number.isFinite(at)) throw new RangeError('typing needs a finite timestamp');
      if (typeof label !== 'string' || typeof actor !== 'string' || !actor)
        throw new HistoryError('a step has a string label and names its actor');
      if (stack.isOpen() !== Boolean(run)) throw new HistoryError('typing needs control of the open gesture');

      const nextSelection = selected === undefined ? selection : selectionOf(selected);
      const continues = run && run.blockId === blockId && run.field === field && run.actor === actor &&
        sameSelection(run.selection, nextSelection) && at >= run.at && at - run.at < windowMs;
      const result = apply(section, op);

      if (!continues) {
        flush();
        stack.begin(label, { actor, selection: nextSelection, text: true });
      }
      stack.record(result.inverse);
      selection = nextSelection;
      run = { blockId, field, actor, at, selection };
      return result.section;
    },
    flush,
    select(/** @type {Selection | null} */ next) {
      const snapshot = selectionOf(next);
      if (run && !sameSelection(run.selection, snapshot)) flush();
      stack.select(snapshot);
      selection = snapshot;
    },
    undo(/** @type {any} */ section) { return take('undo', section); },
    redo(/** @type {any} */ section) { return take('redo', section); },
  };
}

/** @param {Run['selection']} a @param {Run['selection']} b */
function sameSelection(a, b) {
  return a === b || Boolean(a && b && a.section === b.section && a.ids.length === b.ids.length &&
    a.ids.every((id, index) => id === b.ids[index]));
}
