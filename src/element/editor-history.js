import { createStack } from '../history/stack.js';
import { applyMoveBlock } from '../ops/move-block.js';
import { OpRefused } from '../ops/place.js';
import { toCoreOp } from './core-ops.js';
import { applyEditorOp } from './proof.js';

/** @param {{ local: () => boolean, core: () => boolean }} request */
export function editorHistory(request) {
  const apply = (section, op, replay = false) => request.core() && op.op === 'move-block'
    ? applyMoveBlock(section, op) : applyEditorOp(section, op, request.local(), replay);
  const stack = createStack({ apply });
  return Object.assign(stack, {
    // Validate the whole gesture, including whether Core can represent the inverse, before sending any part.
    prepare(base, plan) {
      let section = base;
      return plan.map((op) => {
        if (op?.op === 'restore-removed-block' || op?.op === 'restore-site-styles') {
          const what = op.op === 'restore-removed-block' ? 'Restoring a removed block' : 'Putting back site styles';
          throw new OpRefused('unsupported-op', `${what} is only available through Undo.`);
        }
        const wire = request.core() ? toCoreOp(op, section) : op;
        const result = apply(section, op);
        section = result.section;
        if (request.core()) toCoreOp(result.inverse, section);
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
      return { ...result, ops, commit: () => stack.restoreSnapshot(trial.snapshot(Infinity)) };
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
