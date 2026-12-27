// The undo history: one gesture is one undo step (law UNDO-1, docs/SEAMS.md seam 2 rule 6). begin(label) opens a
// transaction, record(inverse) adds the op that undoes each op the gesture applied, and commit() closes it as one
// entry. undo(section) applies the entry's inverses newest first and moves it to the redo stack, holding the ops that
// redo it; redo(section) applies those and moves it back. Each entry keeps its label (labels.js), its actor ('person'
// or an agent's name) and the selection before and after it (select.js). Sections are never changed in place: each
// call returns a new one, and an op refused part way through leaves both stacks as they were. What callers pass is
// read as own data (own-read.js) and refused as a HistoryError before anything changes.

import { UNDO_LIMIT, labelOf, titleOf, stepNames } from './labels.js';
import { UNREADABLE, ownEntries, ownList, ownRecord, ownSelection } from './own-read.js';
import { copySel, selFor } from './select.js';

/** @typedef {import('./select.js').Selection} Selection */
/** @typedef {'undo' | 'redo'} Side */
/** @typedef {(section: any, op: any) => { section: any, inverse: any }} Apply */
/**
 * One undo step. `ops` are the ops that take it, applied last to first: on the undo stack the inverses in the order
 * they were recorded, on the redo stack the ops that redo it, the gesture's first op last.
 * @typedef {{ label: string, actor: string, text: boolean, before: Selection | null, after: Selection | null,
 *   ops: any[], of?: symbol }} Entry `of`: what made it, for as long as the page is open (form-steps.js)
 * @typedef {{ label: string, actor: string, before: Selection | null, after: Selection | null }} Step
 */

/** The actor of a step a person made. Any other actor is an agent's name. */
export const PERSON = 'person';

/** A history call made out of order: record or commit with no gesture open, or begin while one is. */
export class HistoryError extends Error {
  constructor(/** @type {string} */ message) { super(message); this.name = 'HistoryError'; }
}

/** Options read as own data, or refused. @param {unknown} value @param {string} what */
export function optionsOf(value, what) {
  const data = ownRecord(value);
  if (data === UNREADABLE) throw new HistoryError(`${what} needs readable options`);
  return /** @type {Record<string, any>} */ (data);
}

/** A selection copied from own data, null for none, or refused. @param {unknown} value @returns {Selection | null} */
export function selectionOf(value) {
  const selection = ownSelection(value);
  if (selection === UNREADABLE) throw new HistoryError('a selection needs a section and a dense list of string ids');
  return selection;
}

/** Ops as a dense list read once. @param {unknown} value @returns {any[]} */
function opsOf(value) {
  const ops = ownList(value);
  if (ops === UNREADABLE) throw new HistoryError('expected a dense list of ops');
  return ops;
}

/** A snapshot side's entries, each rebuilt from its own data. @param {unknown} value @returns {Entry[]} */
function entriesOf(value) {
  const entries = ownEntries(value);
  if (entries === UNREADABLE) throw new HistoryError('a snapshot needs dense lists of readable entries');
  return entries;
}

/** @param {Entry} e @returns {Step} */
const stepOf = (e) => ({ label: e.label, actor: e.actor, before: copySel(e.before), after: copySel(e.after) });

/**
 * A new, empty history.
 * @param {{ apply?: Apply, limit?: number }} [options]
 * @param {Apply} [defaultApply]
 */
export function createTransactions(options, defaultApply = undefined) {
  const { apply = defaultApply, limit = UNDO_LIMIT } = optionsOf(options, 'a history');
  if (typeof apply !== 'function') throw new HistoryError('a history applies ops with a function');
  // Checked here: coerced at a commit, a limit could throw after the step is pushed.
  if (limit !== Infinity && !(Number.isSafeInteger(limit) && limit >= 0)) throw new RangeError('invalid undo limit');
  /** @type {Entry[]} */ const undos = [];
  /** @type {Entry[]} */ const redos = [];
  /** @type {Entry | null} */ let open = null;
  /** @type {{ key: symbol, entry: Entry } | null} */ let sequence = null;
  /** @type {Selection | null} */ let held = null; // the selection now, as the last step or select() left it
  /** No spread: a long list meets no argument limit. */
  const refill = (/** @type {Entry[]} */ list, /** @type {Entry[]} */ items) => {
    list.length = 0;
    for (const item of items) list.push(item);
  };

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
      // Both sides are read in full before either stack changes.
      const kept = { undo: entriesOf(undo), redo: entriesOf(redo) };
      refill(undos, kept.undo);
      refill(redos, kept.redo);
    },
    /** Captures the closed undo and redo stacks for restoring a saved editor state. */
    checkpoint() {
      const undo = [...undos], redo = [...redos];
      return () => {
        refill(undos, undo);
        refill(redos, redo);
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
      const before = selection === undefined ? held : selectionOf(selection);
      open = { label, actor, text: !!text, before, after: null, ops: [] };
    },
    /** Adds the op that undoes one op the open gesture applied. */
    record(inverse) {
      if (!open) throw new HistoryError('record with no gesture open');
      open.ops.push(inverse);
    },
    /**
     * Closes the gesture as one undo step and empties the redo stack. A gesture that recorded nothing makes no step.
     * @param {{ selection?: Selection | null, group?: symbol, of?: symbol }} [options] group links writes in a held
     *   gesture
     * @returns {Step | null}
     */
    commit(options) {
      if (!open) throw new HistoryError('commit with no gesture open');
      const { selection, group, of } = optionsOf(options, 'a commit');
      const after = selection === undefined ? held : selectionOf(selection); // read before the gesture closes
      const entry = open;
      open = null; // closed even when it made no step
      entry.after = after;
      if (typeof of === 'symbol') entry.of = of;
      held = copySel(after);
      if (!entry.ops.length) return null;
      // A save may close one batch before the next key arrives. Join only adjacent accepted batches
      // from that gesture. Replace the entry so a checkpoint taken during the save stays unchanged.
      if (sequence && sequence.key === group && sequence.entry === undos.at(-1)) {
        undos.pop();
        entry.before = sequence.entry.before;
        entry.ops = sequence.entry.ops.concat(entry.ops);
      }
      sequence = typeof group === 'symbol' ? { key: group, entry } : null;
      undos.push(entry);
      redos.length = 0;
      while (undos.length > limit) undos.shift();
      return stepOf(entry);
    },
    /**
     * Applies `ops` to `section` as one gesture: one step with `label`. A refused op throws and records nothing.
     * @param {any} section @param {string} label @param {any[]} ops
     * @param {{ actor?: string, before?: Selection | null, after?: Selection | null, text?: boolean,
     *   group?: symbol, of?: symbol }} [options]
     */
    gesture(section, label, ops, options) {
      const { actor, before, after, text, group, of } = optionsOf(options, 'a gesture');
      // Read before begin, so a refusal leaves no gesture open; begin reads `before` itself.
      const list = opsOf(ops), closing = after === undefined ? undefined : selectionOf(after);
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
      return { section: next, step: stack.commit({ selection: closing, group, of }) };
    },
    /** Tells the history what is selected now. During a gesture this moves only its after (begin kept its before). */
    select(/** @type {Selection | null} */ selection) { held = selectionOf(selection); },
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
