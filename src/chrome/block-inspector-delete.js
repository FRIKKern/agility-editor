import { blockDeleteLock } from '../core/block-content.js';
import { createChromeButton } from './button.js';
import { SECOND_TAP } from './press-rest.js';

let nextNote = 0;

/** Delete block, last in the panel's row of buttons, and why the block can't be deleted.
 * @param {Document} doc @param {HTMLElement} actions the row @param {(() => void) | undefined} onDelete */
export function createDelete(doc, actions, onDelete) {
  if (!onDelete) return undefined;
  const remove = createChromeButton(doc, 'Delete block', onDelete), note = doc.createElement('p');
  // The first click selects the neighbour. A second tap by finger or pen can have a click count of one.
  let down = '', previous = '', last = 0;
  remove.slot.addEventListener('pointerdown', ev => { down = ev.pointerType; });
  remove.slot.addEventListener('click', ev => {
    const tool = /** @type {PointerEvent} */ (ev).pointerType || (ev.detail ? down : '');
    down = '';
    const again = (tool === 'touch' || tool === 'pen') && tool === previous && ev.timeStamp - last < SECOND_TAP;
    previous = tool;
    last = ev.timeStamp;
    if (ev.detail > 1 || again) ev.stopImmediatePropagation();
  }, true);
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
