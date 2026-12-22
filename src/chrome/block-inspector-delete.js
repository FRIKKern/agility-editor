// Delete block, beside Apply, and under it why a block can't be deleted.
import { blockDeleteLock } from '../core/block-content.js';
import { createChromeButton } from './button.js';

let nextNoteId = 0;

/** @param {Document} doc @param {() => void} onDelete */
export function createDeleteButton(doc, onDelete) {
  const { host, slot, setDisabled } = createChromeButton(doc, 'Delete block', onDelete);
  const note = doc.createElement('p');
  slot.dataset.variant = 'destructive';
  host.setAttribute('focusable-when-disabled', '');
  note.id = `agility-delete-note-${++nextNoteId}`;
  return {
    nodes: [host, note],
    /** @param {import('../model/types.js').Block | null} block
     * @param {{ readOnly: boolean, onlyBlock: boolean }} state */
    sync(block, state) {
      const reason = block ? blockDeleteLock(block, state) : '';
      host.hidden = !block;
      setDisabled(!block || Boolean(reason));
      note.hidden = !reason;
      note.textContent = reason;
      if (reason) slot.setAttribute('aria-describedby', note.id);
      else slot.removeAttribute('aria-describedby');
    },
  };
}
