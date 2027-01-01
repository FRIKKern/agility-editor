/** @import { Section } from '../model/types.js' */
import { joined } from '../history/form-steps.js';
import { sameOwnData } from '../history/own-equal.js';
import { ADDED_TEXT, createStack } from '../history/stack.js';
import { applyMoveBlock } from '../ops/move-block.js';
import { OpRefused } from '../ops/place.js';
import { checkIncomingOp, checkIncomingOps } from '../ops/incoming-op.js';
import { checkRemoteOp, toCoreOp } from './core-ops.js';
import { applyFieldStep, FIELD_STEPS } from './field-step.js';
import { addInstead } from './instead.js';
import { applyEditorOp } from './proof.js';
import { withShownWords } from './words-back.js';

/** `own`: the author did it on the canvas, with a key or a move button, or took it back or again. A step through the
 * editor's `apply`, from a panel or an app, isn't, nor is one from the server.
 * @typedef {(before: Section, after: Section, own: boolean) => void} Taken */
/** Where the caret goes on Undo and on Redo: at letter `place` of block `id`, with all marked from letter `from`.
 * @typedef {Record<'undo' | 'redo', { id: string, place: number, from?: number, mode?: 'draft' }>} Carets */
/** Who hears of each step, before the page is drawn with it. They stay when the page is replaced.
 * @type {WeakMap<object, Taken[]>} */ const followers = new WeakMap();

/** The steps that write the words of a paragraph. */
const WORDS = ['paragraph-content', 'field-value', 'patch-block'];

/** @param {{ local: () => boolean, core: () => boolean, busy?: () => boolean }} request the editor's own, the same for
 * all its pages */
export function editorHistory(request) {
  const tell = (/** @type {Parameters<Taken>} */ ...step) => {
    for (const run of followers.get(request) ?? []) run(...step);
  };
  // Local drafts persist the whole section. Only contract 0.2 can send the move to a remote host.
  const canReorder = () => request.local() || request.core();
  const edit = (section, op, replay) => {
    const result = applyEditorOp(section, op, request.local(), replay);
    // Core can't take a key away, so its Undo of a text's first words puts back what showed there (words-back.js).
    const words = request.core() && op.op === 'patch-block' && op.set ? withShownWords(section, op) : null;
    return words ? { ...result, inverse: applyEditorOp(words, op).inverse } : result;
  };
  const apply = (section, op, replay = false) => FIELD_STEPS.includes(op.op)
    ? applyFieldStep(section, op, request.local(), replay) : op.op === 'move-block' && canReorder()
    ? applyMoveBlock(section, op) : edit(section, op, replay);
  const stack = createStack({ apply }), { gesture } = stack;
  /** Where the caret stood round a step, by what marks it. @type {Map<symbol, Carets>} */ const carets = new Map();
  /** @type {{ of: symbol, id: string } | null} who makes the next step in the words of `id` */ let maker = null;
  /** @type {[ReadonlySet<unknown>, unknown] | undefined} the last that `joinForm` joined */ let last;
  const madeBy = (/** @type {any[]} */ [op]) => op.id === maker?.id && WORDS.includes(op.op) ? maker?.of : undefined;
  /** Whether a step among the newest `count` does nothing. */
  const idle = (steps, section, count) => {
    const trial = createStack({ apply: (at, op) => apply(at, op, true) });
    trial.restoreSnapshot(steps);
    for (let at = section; count > 0; count--) {
      const next = trial.undo(at)?.section;
      if (!next || sameOwnData(at, next)) return true;
      at = next;
    }
    return false;
  };
  return Object.assign(stack, {
    /** Runs `run`. A step it makes in the words of block `id` is marked `of`. */
    as(/** @type {symbol} */ of, /** @type {string} */ id, /** @type {() => any} */ run) {
      maker = { of, id };
      try { return run(); } finally { maker = null; }
    },
    holds: (/** @type {unknown} */ of) => Object.values(stack.snapshot(Infinity)).flat().some((each) => each.of === of),
    /** Cancel in "Edit paragraph" takes the form's steps out (../history/form-steps.js). The page stays as it is.
     * @param {Section} section @param {ReadonlySet<unknown>} forms @param {unknown} field
     * @returns {unknown[] | null | undefined} those that went. null: it isn't certain, and the history stays */
    joinForm(section, forms, field) {
      const { undo, redo } = stack.snapshot(Infinity), next = joined(undo, forms, field);
      if (!next) return /** @type {null | undefined} */ (next);
      const steps = { undo: next.undo, redo };
      try {
        if (idle(steps, section, next.undo.filter(({ of }) => of === field).length)) return null;
      } catch { return null; }
      stack.restoreSnapshot(steps);
      last = [forms, field];
      return next.forms;
    },
    /** The same in steps that were kept before that (../chrome/standalone-history.js). They are `steps` if it does
     * nothing there.
     * @template {{ undo: import('../history/stack.js').Entry[] }} T @param {T} steps @returns {T} */
    joinKept(steps) {
      const next = last && joined(steps.undo, ...last);
      return next ? { ...steps, undo: next.undo } : steps;
    },
    canReorder,
    redoText() {
      const step = stack.snapshot(1).redo[0];
      return step?.of === ADDED_TEXT ? step.after?.ids[0] : undefined;
    },
    /** Where the caret goes after the Undo or Redo just taken, if that is known. @param {'undo' | 'redo'} side */
    caretAfter: (side) => carets.get(stack.snapshot(1)[side === 'undo' ? 'redo' : 'undo'][0]?.of)?.[side],
    /** Whether an app has yet to answer a step. Until then no other is taken. */
    busy: request.busy,
    follow(/** @type {Taken} */ run) { followers.set(request, [...followers.get(request) ?? [], run]); },
    /** @param {Section} base @param {string} label @param {any[]} plan @param {any} how */
    gesture(base, label, plan, { own = false, ...how } = {}) {
      const { typed, caret } = own || {};
      // What the author had written before that is a step of its own, though it is sent with it.
      if (typed) {
        const at = how.before && { ...how.before, ids: [typed.id] };
        const first = plan.slice(0, typed.count), before = { ...how, own: true, after: at };
        const { section } = this.gesture(base, typed.label, first, before);
        return this.gesture(section, label, plan.slice(typed.count), { ...how, before: at, own: { caret } });
      }
      const first = plan[0];
      // Only the palette's single text block. A split or a copy can also insert and select a paragraph.
      const added = own?.palette && first.op === 'insert-after'
        && first.block.id === own.after[0] && plan.slice(1).every(op => op.op === 'place');
      const of = caret ? Symbol('caret') : added ? ADDED_TEXT : madeBy(plan);
      if (caret) carets.set(of, caret);
      const result = gesture(base, label, plan, { ...how, of });
      tell(base, result.section, !!own);
      return result;
    },
    /** The author's step goes in late, on the page as it is by now: `base` was the one it was made for. What Redo can
     * do stays. null: something has been moved, added or deleted since, and it doesn't fit.
     * @param {Section} base @param {Section} now @param {string} label @param {any[]} plan @param {any} how */
    late(base, now, label, plan, how) {
      const order = (/** @type {Section} */ at) => at.blocks.map(({ id }) => id);
      if (!sameOwnData([base.layout, order(base)], [now.layout, order(now)])) return null;
      const { redo } = stack.snapshot(Infinity), { section } = this.gesture(now, label, plan, { ...how, own: true });
      stack.restoreSnapshot({ undo: stack.snapshot(Infinity).undo, redo });
      return section;
    },
    // A gesture's own copy of its plan, checked first so no accessor runs and no oversized list is copied.
    copy(plan) {
      checkIncomingOps(plan);
      return structuredClone(plan);
    },
    // Validate the whole gesture before sending any part, including whether a host that takes ops can take its
    // inverse: Undo sends that inverse through the same check (commit.js), so it is refused now rather than then.
    prepare(base, plan) {
      const step = {};
      try { return this.check(base, plan, step); } catch (error) {
        try { addInstead(error, step, this.check); } catch { /* No advice. */ }
        throw error;
      }
    },
    check(base, plan, step = {}) {
      let section = base;
      return plan.map((op) => {
        Object.assign(step, { section, op });
        checkIncomingOp(op);
        if (op.op === 'restore-removed-block')
          throw new OpRefused('unsupported-op', 'Restoring a removed block is only available through Undo.');
        const wire = request.core() ? toCoreOp(op, section) : op;
        const result = apply(section, op);
        section = result.section;
        if (request.core()) toCoreOp(result.inverse, section);
        else if (!request.local()) checkRemoteOp(result.inverse);
        return wire;
      });
    },
    // Preview on a separate stack. Keep the actual entries (including private inverse permissions) by reference.
    preview(side, base) {
      const ops = [];
      const trial = createStack({ apply(section, op) {
        ops.push(request.core() ? toCoreOp(op, section) : op);
        const result = apply(section, op, true);
        if (request.core()) toCoreOp(result.inverse, result.section);
        return result;
      } });
      trial.restoreSnapshot(stack.snapshot(Infinity));
      const result = trial[side](base);
      if (!result) return null;
      return { ...result, ops, commit() {
        stack.restoreSnapshot(trial.snapshot(Infinity));
        tell(base, result.section, true);
      } };
    },
  });
}

/** @param {() => ReturnType<typeof editorHistory>} current @param {() => boolean} busy */
export function historyControls(current, busy) {
  return {
    historySteps: (/** @type {'undo' | 'redo'} */ side) => current().steps(side),
    canUndo: () => !busy() && current().steps('undo').length > 0,
    undoTitle: () => current().title('undo'),
    canRedo: () => !busy() && current().steps('redo').length > 0,
    redoTitle: () => current().title('redo'),
  };
}
