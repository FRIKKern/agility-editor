/** @import { Section } from '../model/types.js' */
import { createStack } from '../history/stack.js';
import { applyMoveBlock } from '../ops/move-block.js';
import { OpRefused } from '../ops/place.js';
import { checkIncomingOp, checkIncomingOps } from '../ops/incoming-op.js';
import { checkRemoteOp, toCoreOp } from './core-ops.js';
import { applyFieldStep, FIELD_STEPS } from './field-step.js';
import { applyEditorOp } from './proof.js';
import { withShownWords } from './words-back.js';

/** `own`: the author did it on the canvas, with a key or a move button, or took it back or again. A step through the
 * editor's `apply`, from a panel or an app, isn't, nor is one from the server.
 * @typedef {(before: Section, after: Section, own: boolean) => void} Taken */
/** Who hears of each step, before the page is drawn with it. They stay when the page is replaced.
 * @type {WeakMap<object, Taken[]>} */ const followers = new WeakMap();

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
  return Object.assign(stack, {
    canReorder,
    /** Whether an app has yet to answer a step. Until then no other is taken. */
    busy: request.busy,
    follow(/** @type {Taken} */ run) { followers.set(request, [...followers.get(request) ?? [], run]); },
    /** @param {Section} base @param {string} label @param {any[]} plan @param {any} how */
    gesture(base, label, plan, { own = false, ...how } = {}) {
      const result = gesture(base, label, plan, how);
      tell(base, result.section, !!own);
      return result;
    },
    // A gesture's own copy of its plan, checked first so no accessor runs and no oversized list is copied.
    copy(plan) {
      checkIncomingOps(plan);
      return structuredClone(plan);
    },
    // Validate the whole gesture before sending any part, including whether a host that takes ops can take its
    // inverse: Undo sends that inverse through the same check (commit.js), so it is refused now rather than then.
    prepare(base, plan) {
      let section = base;
      return plan.map((op) => {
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
