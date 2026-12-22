// A block from + Block opens on its first words, all selected, so typing replaces them: 'quote' is the canvas
// writer's name for that, after the block that had it first. Like Enter, it needs its caret before the host hears the
// new batch and locks the canvas.
import { deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { addedName, addedWords } from '../core/added-said.js';
import { templateGroupAt } from '../core/block-templates.js';
import { noteAdded } from './edit-hint.js';

/** @import { EditorOp } from './proof.js' */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */

/** Whether the heading `id` came with a paragraph right below it, so Enter goes on there.
 * @param {import('../model/types.js').Block[]} blocks @param {string} id */
export function leadsOn(blocks, id) {
  const at = blocks.findIndex((block) => block.id === id), next = blocks[at + 1];
  return next?.type === 'paragraph' && templateGroupAt(blocks, at).includes(next.id);
}

/** @param {HTMLElement} canvas @param {Controller} ctrl @param {(text: string) => string} say
 * @param {ReturnType<typeof import('./canvas-writing.js').canvasWriter>} open */
export function blockInserter(canvas, ctrl, say, open) {
  /** @param {EditorOp | EditorOp[]} ops @param {string} label @param {string} id the block to write in
   * @param {HTMLElement} [trigger] */
  return function insertBlock(ops, label, id, trigger) {
    const from = deepActiveElement(canvas);
    const blocks = [ops].flat().flatMap((op) => op.op === 'insert-after' ? [op.block] : []);
    const added = addedWords(label, blocks);
    const result = ctrl.applyText(ops, label, {
      after: [id],
      // A slow host can accept after the palette closes. Respect focus that has left the palette.
      get focus() {
        const active = deepActiveElement(canvas);
        return active === from || active === trigger;
      },
      report(error) {
        if (error) { say(`Could not add ${addedName(label)}. ${error.message}`); return; }
        const target = selectionFocusTarget(canvas, id, null);
        const here = target && ctrl.selected[0] === id && deepActiveElement(canvas) === target;
        noteAdded(canvas, added);
        if (!here || !open(target, '', 'quote')) say(added);
        noteAdded(canvas, '');
      },
    });
    return typeof result !== 'string' || !result;
  };
}
