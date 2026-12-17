// The undo history: one gesture is one undo step (law UNDO-1, docs/SEAMS.md seam 2 rule 6). begin(label) opens a
// transaction, record(inverse) adds the op that undoes each op the gesture applied, and commit() closes it as one
// entry. undo(section) applies the entry's inverses newest first and moves it to the redo stack, holding the ops that
// redo it; redo(section) applies those and moves it back. Each entry keeps its label (labels.js), its actor ('person'
// or an agent's name) and the selection before and after it (select.js). Sections are never changed in place: each
// call returns a new one, and an op refused part way through leaves both stacks as they were. Options, ops and
// snapshots are read as own data (own-read.js): Object.prototype never supplies an option, and no getter runs.

import { applyOp } from '../ops/place.js';
import { UNDO_LIMIT, labelOf, titleOf, stepNames } from './labels.js';
import { UNREADABLE, ownList, ownRecord } from './own-read.js';
import { copySel, selFor } from './select.js';

/** @typedef {import('./select.js').Selection} Selection */
/** @typedef {'undo' | 'redo'} Side */
/** @typedef {(section: any, op: any) => { section: any, inverse: any }} Apply */
/**
 * One undo step. `ops` are the ops that take it, applied last to first: on the undo stack the inverses in the order
 * they were recorded, on the redo stack the ops that redo it, the gesture's first op last.
 * @typedef {{ label: string, actor: string, text: boolean, before: Selection | null, after: Selection | null,
 *   ops: any[] }} Entry
 * @typedef {{ label: string, actor: string, before: Selection | null, after: Selection | null }} Step
 */

export const STANDALONE_HISTORY = Symbol('standalone history');

/** The actor of a step a person made. Any other actor is an agent's name. */
export const PERSON = 'person';

/** A history call made out of order: record or commit with no gesture open, or begin while one is. */
export class HistoryError extends Error {
  constructor(/** @type {string} */ message) { super(message); this.name = 'HistoryError'; }
}

/** An options bag read as own data; one that cannot be read is refused. @param {unknown} value @param {string} what */
export function optionsOf(value, what) {
  const data = ownRecord(value);
  if (data === UNREADABLE) throw new HistoryError(`${what} needs readable options`);
  return /** @type {Record<string, any>} */ (data);
}

/** The ops of a gesture or an entry, as a dense list read once. @param {unknown} value @returns {any[]} */
function opsOf(value) {
  const ops = ownList(value);
  if (ops === UNREADABLE) throw new HistoryError('expected a dense list of ops');
  return ops;
}

/** A snapshot's entry, rebuilt from its own data. @param {unknown} value @returns {Entry} */
function entryOf(value) {
  const { label, actor, text, before = null, after = null, ops } = optionsOf(value, 'a history entry');
  if (typeof label !== 'string' || typeof actor !== 'string' || !actor || typeof text !== 'boolean')
    throw new HistoryError('a history entry has a string label, an actor and a text flag');
  return { label, actor, text, before, after, ops: opsOf(ops) };
}

/** @param {unknown} value @returns {Entry[]} */
function entriesOf(value) {
  const list = ownList(value);
  if (list === UNREADABLE) throw new HistoryError('a snapshot needs dense undo and redo lists');
  return list.map(entryOf);
}

/** @param {Entry} e @returns {Step} */
const stepOf = (e) => ({ label: e.label, actor: e.actor, before: copySel(e.before), after: copySel(e.after) });

/**
 * A new, empty history.
 * @param {{ apply?: Apply, limit?: number }} [options] apply: how an op is applied (the arrangement verbs by default)
 */
export function createStack(options) {
  const { apply = applyOp, limit = UNDO_LIMIT } = optionsOf(options, 'a history');
  if (typeof apply !== 'function') throw new HistoryError('a history applies ops with a function');
  // Checked once here: a limit coerced at each commit could throw after the step is already pushed.
  if (limit !== Infinity && !(Number.isSafeInteger(limit) && limit >= 0)) throw new RangeError('invalid undo limit');
  /** @type {Entry[]} */ const undos = [];
  /** @type {Entry[]} */ const redos = [];
  /** @type {Entry | null} */ let open = null;
  /** @type {Selection | null} */ let held = null; // the selection now, as the last step or select() left it

  /** Applies `ops` last to first; returns the new section and the ops that take it back, also applied last to first. */
  const run = (section, ops) => {
    let next = section;
    const back = [];
    for (let i = ops.length - 1; i >= 0; i--) {
      const r = apply(next, ops[i]);
      next = r.section;
      back.push(r.inverse);
    }
    return { section: next, back };
  };

  const sideOf = (/** @type {Side} */ side) => (side === 'redo' ? redos : undos);

  /** Takes the top entry of `from` onto `to`. Returns null when there is nothing to take. */
  const take = (/** @type {Side} */ side, section, from, to) => {
    if (open) throw new HistoryError(`${side} while the gesture "${open.label}" is open`); // close it first
    const entry = from.at(-1);
    if (!entry) return null;
    const done = run(section, entry.ops);
    from.pop();
    to.push({ ...entry, ops: done.back });
    const selection = selFor(side, entry);
    if (selection !== undefined) held = copySel(selection);
    return { section: done.section, selection, label: entry.label, actor: entry.actor };
  };

  const stack = {
    /** The closed entries, oldest first, for the standalone history store. */
    snapshot(/** @type {number} */ count) { return { undo: undos.slice(-count), redo: redos.slice(-count) }; },
    /** @param {{ undo: Entry[], redo: Entry[] }} snapshot */
    restoreSnapshot(snapshot) {
      const { undo, redo } = optionsOf(snapshot, 'a snapshot');
      // Both sides are read in full before either stack changes, so a refused snapshot leaves them as they were.
      const kept = { undo: entriesOf(undo), redo: entriesOf(redo) };
      undos.splice(0, undos.length, ...kept.undo);
      redos.splice(0, redos.length, ...kept.redo);
    },
    /** Captures the closed undo and redo stacks for restoring a saved editor state. */
    checkpoint() {
      const undo = [...undos], redo = [...redos];
      return () => {
        undos.splice(0, undos.length, ...undo);
        redos.splice(0, redos.length, ...redo);
      };
    },
    /**
     * Opens one gesture. `selection` is what was selected before it (default: the held selection); `text` marks a
     * text edit's step, whose undo and redo bring no selection back.
     * @param {string} label
     * @param {{ actor?: string, selection?: Selection | null, text?: boolean }} [options]
     */
    begin(label, options) {
      if (open) throw new HistoryError(`begin "${label}" while the gesture "${open.label}" is open`);
      const { actor = PERSON, selection, text = false } = optionsOf(options, 'a step');
      if (typeof label !== 'string' || typeof actor !== 'string' || !actor)
        throw new HistoryError('a step has a string label and names its actor');
      const before = selection === undefined ? held : copySel(selection);
      open = { label, actor, text: !!text, before, after: null, ops: [] };
    },
    /** Adds the op that undoes one op the open gesture applied. */
    record(inverse) {
      if (!open) throw new HistoryError('record with no gesture open');
      open.ops.push(inverse);
    },
    /**
     * Closes the gesture as one undo step and empties the redo stack. A gesture that recorded nothing makes no step.
     * @param {{ selection?: Selection | null }} [options] selection: what is selected after it (default: held)
     * @returns {Step | null}
     */
    commit(options) {
      if (!open) throw new HistoryError('commit with no gesture open');
      const { selection } = optionsOf(options, 'a commit');
      const entry = open;
      open = null; // closed even when it made no step
      entry.after = selection === undefined ? held : copySel(selection);
      held = copySel(entry.after);
      if (!entry.ops.length) return null;
      undos.push(entry);
      redos.length = 0;
      while (undos.length > limit) undos.shift();
      return stepOf(entry);
    },
    /**
     * Applies `ops` to `section` as one gesture: one step with `label`. A refused op throws and records nothing.
     * @param {any} section @param {string} label @param {any[]} ops
     * @param {{ actor?: string, before?: Selection | null, after?: Selection | null, text?: boolean }} [options]
     */
    gesture(section, label, ops, options) {
      const { actor, before, after, text } = optionsOf(options, 'a gesture');
      const list = opsOf(ops); // read before begin, so a refused list leaves no gesture open
      stack.begin(label, { actor, selection: before, text });
      let next = section;
      try {
        for (const op of list) {
          const r = apply(next, op);
          next = r.section;
          stack.record(r.inverse);
        }
      } catch (err) {
        open = null;
        throw err;
      }
      return { section: next, step: stack.commit({ selection: after }) };
    },
    /** Tells the history what is selected now. During a gesture this moves only its after (begin kept its before). */
    select(/** @type {Selection | null} */ selection) { held = copySel(selection); },
    /**
     * Undoes the newest step on `section`. Returns null when there is none, else the section before the step, its
     * label and actor, and the selection to bring back (undefined: the step kept none, the caller's rule holds).
     */
    undo(section) { return take('undo', section, undos, redos); },
    /** Redoes the newest undone step on `section`, returning the section after it, as undo() does. */
    redo(section) { return take('redo', section, redos, undos); },

    /** The steps Undo (or Redo) would take, nearest first. */
    steps(/** @type {Side} */ side = 'undo') { return sideOf(side).map(stepOf).reverse(); },
    /** The Undo (or Redo) button's title: "Undo Moved a block", or plain "Undo". */
    title(/** @type {Side} */ side = 'undo') { return titleOf(side, labelOf(sideOf(side))); },
    /** The labels of up to `n` steps Undo (or Redo) would take, nearest first, 'Edit' for an unlabelled one. */
    names(/** @type {Side} */ side = 'undo', /** @type {number | undefined} */ n = undefined) {
      return stepNames(sideOf(side), n);
    },
    /** Whether a gesture is open now. */
    isOpen() { return !!open; },
  };
  return stack;
}
