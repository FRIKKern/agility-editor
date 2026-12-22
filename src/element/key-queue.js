// Enter or Escape in a text box while the page saves waits for that save, and the box takes no keys meanwhile. What
// the author goes on typing is kept here and typed for them once the next box is open, so fast typing loses nothing.
import { deepActiveElement } from '../canvas/grid.js';
import { keepKey, spelled, typeInto } from '../canvas/typed-keys.js';
import { sayKey } from './key-note.js';

const BOX = '[data-slot="agility-text"]';
const FIELD = 'input, textarea, [data-slot="agility-text"]';

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @returns {(keys: string[]) => void} types `keys` in the field that has focus now */
export function keyQueue(canvas, ctrl) {
  /** @type {string[]} */ let keys = [];
  let holding = false;
  /** @type {Element | null} the box that waits */ let from = null;
  const at = (/** @type {string} */ selector) => {
    const field = /** @type {HTMLTextAreaElement | null} */ (deepActiveElement(canvas));
    return field?.closest?.(selector) && !field.readOnly ? field : null;
  };

  function drain(selector = BOX) {
    holding = false;
    const first = at(selector);
    // The save failed, so its box is still open: the words go on after a space, where the caret was.
    if (first && first === from && keys.length) typeInto(first, ' ');
    from = null;
    while (keys.length && !holding) {
      const field = at(selector);
      if (!field) {
        const words = spelled(keys);
        keys = [];
        if (words) sayKey(canvas, `“${words}” was not typed. Press Enter to write in this block.`);
        return;
      }
      const text = [];
      while (keys.length && keys[0] !== 'Enter') text.push(keys.shift());
      if (text.length) { typeInto(field, text.join('')); continue; }
      keys.shift();
      const Key = canvas.ownerDocument.defaultView?.KeyboardEvent ?? KeyboardEvent;
      const enter = new Key('keydown', { key: 'Enter', bubbles: true, cancelable: true, composed: true });
      if (field.dispatchEvent(enter) && field.localName === 'textarea') typeInto(field, '\n');
    }
  }

  // Before the box's own listener, which stops an Enter it takes.
  canvas.addEventListener('keydown', (ev) => {
    if (holding) { keepKey(keys, ev); return; }
    const plain = !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !ev.isComposing && ev.keyCode !== 229;
    const saved = ctrl.isReadOnly() && ctrl.writing;
    if ((ev.key !== 'Enter' && ev.key !== 'Escape') || !plain || !saved || !at(BOX)) return;
    holding = true;
    from = at(BOX);
    setTimeout(() => {
      if (ev.defaultPrevented) saved.then(() => setTimeout(() => drain()));
      else { from = null; drain(); }
    });
  }, true);
  return (more) => {
    keys.push(...more);
    if (!holding) drain(FIELD);
  };
}
