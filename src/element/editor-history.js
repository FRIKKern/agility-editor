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
  const stack = createStack({ apply }), { gesture, checkpoint } = stack;
  // Picture questions belong to one use of an address, even if the same block uses it again.
  // Only an accepted step changes them. Its inverse remembers what to put back.
  const pictures = { shown: new Map(), steps: new WeakMap(), refresh: () => {} };
  const source = op => (op.set ?? op.patch)?.src;
  const picture = (op, inverse) => {
    const { shown, steps } = pictures;
    if (!shown.size && !steps.has(op)) return;
    if (op.op !== 'remove-block' && inverse.op !== 'remove-block'
      && !((op.op === 'patch-block' || op.op === 'keep-value') && source(op) !== source(inverse))) return;
    const id = inverse.op === 'remove-block' ? inverse.id : op.id;
    if (shown.has(id)) steps.set(inverse, shown.get(id));
    if (steps.has(op)) shown.set(id, steps.get(op));
    else shown.delete(id);
  };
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
    pictures,
    checkpoint() {
      const restore = checkpoint(), shown = new Map(pictures.shown);
      return () => {
        restore();
        if (!shown.size && !pictures.shown.size) return;
        pictures.shown = new Map(shown);
        queueMicrotask(pictures.refresh); // A checkpoint has no ops event for the panel.
      };
    },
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
    /** Whether an app has yet to answer a step. Until then no other is taken. */
    busy: request.busy,
    follow(/** @type {Taken} */ run) { followers.set(request, [...followers.get(request) ?? [], run]); },
    /** @param {Section} base @param {string} label @param {any[]} plan @param {any} how */
    gesture(base, label, plan, { own = false, ...how } = {}) {
      const first = plan[0];
      // Only the palette's single text block. A split or a copy can also insert and select a paragraph.
      const added = own?.palette && first.op === 'insert-after'
        && first.block.id === own.after[0] && plan.slice(1).every(op => op.op === 'place');
      const of = added ? ADDED_TEXT : madeBy(plan), result = gesture(base, label, plan, { ...how, of });
      // A joined gesture may already have older inverses at the front.
      const back = stack.snapshot(1).undo[0]?.ops;
      plan.forEach((op, i) => picture(op, back[back.length - plan.length + i]));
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
      const copy = structuredClone(plan);
      if (pictures.steps.has(plan[0])) pictures.steps.set(copy[0], pictures.steps.get(plan[0]));
      return copy;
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
      const ops = [], pairs = [];
      const trial = createStack({ apply(section, op) {
        ops.push(request.core() ? toCoreOp(op, section) : op);
        const result = apply(section, op, true);
        pairs.push([op, result.inverse]);
        if (request.core()) toCoreOp(result.inverse, result.section);
        return result;
      } });
      trial.restoreSnapshot(stack.snapshot(Infinity));
      const result = trial[side](base);
      if (!result) return null;
      return { ...result, ops, commit() {
        stack.restoreSnapshot(trial.snapshot(Infinity));
        for (const [op, inverse] of pairs) picture(op, inverse);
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
