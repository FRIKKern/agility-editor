import { blockDeleteLock } from '../core/block-content.js';
import { createChromeButton } from './button.js';

let nextNote = 0;

/** Delete block, last in the panel's row of buttons, and why the block can't be deleted.
 * @param {Document} doc @param {HTMLElement} actions the row @param {(() => void) | undefined} onDelete */
export function createDelete(doc, actions, onDelete) {
  if (!onDelete) return undefined;
  const remove = createChromeButton(doc, 'Delete block', onDelete), note = doc.createElement('p');
  remove.host.setAttribute('focusable-when-disabled', '');
  note.id = `agility-delete-note-${++nextNote}`;
  actions.append(remove.host, note);
  return {
    /** @param {import('../model/types.js').Block | null} block
     * @param {{ readOnly: boolean, onlyBlock: boolean }} state */
    sync(block, state) {
      const reason = block ? blockDeleteLock(block, state) : '';
      remove.host.hidden = !block;
      remove.setDisabled(!block || Boolean(reason));
      note.hidden = !reason;
      note.textContent = reason;
      if (reason) remove.slot.setAttribute('aria-describedby', note.id);
      else remove.slot.removeAttribute('aria-describedby');
    },
  };
}
