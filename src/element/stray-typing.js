// Letters typed at a block that is selected but not open. Over a template's sample words they open the block and
// replace them. Anywhere else they change nothing, and the key note says so and how to write there.
import { deepActiveElement, liveBlock, selectionFocusTarget } from '../canvas/grid.js';
import { boundNote, textField } from '../canvas/text-edit.js';
import { letterOf } from '../canvas/typed-keys.js';
import { starterWords } from '../core/starter-words.js';
import { sayKey } from './key-note.js';

/** @typedef {import('../model/types.js').Block} Block */
/** A Space this soon after a letter is part of the typing, so it does not pick the block up. */
export const TYPING_MS = 1500;
const MODIFIERS = ['Shift', 'Alt', 'AltGraph', 'Control', 'Meta', 'CapsLock', 'Dead'];

/** @param {Block | undefined} block @param {string} bound @param {boolean} several */
function howTo(block, bound, several) {
  if (several) return 'Select one block to write in it.';
  if (!block) return 'Select a block to write in it.';
  if (bound) return bound.endsWith('.') ? bound : `${bound}.`;
  const field = textField(block);
  if (field === 'caption') return 'Press Enter to write a caption.';
  return field ? 'Press Enter to write in this block.' : 'Press Enter to edit this block.';
}

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {ReturnType<typeof import('./canvas-writing.js').canvasWriter>} open */
export function strayTyping(canvas, ctrl, open) {
  let typed = -Infinity, on = '';
  const noteText = () => [...canvas.parentElement?.children ?? []]
    .find((el) => el.getAttribute('data-slot') === 'agility-key-note')?.textContent ?? '';

  canvas.addEventListener('keydown', (ev) => {
    const target = /** @type {Element} */ (ev.target);
    // A block or its resize handle has focus, or the canvas itself. A text box is neither.
    const block = target === canvas || target === liveBlock(canvas, target) || target.closest?.('[data-resize]');
    if (!block || ev.defaultPrevented || ev.isComposing) return;
    const letter = letterOf(ev), [id = '', other] = ctrl.selected;
    if (!letter) { if (!MODIFIERS.includes(ev.key)) on = ''; return; }
    if (letter === ' ') {
      if (on && on === id && ev.timeStamp - typed < TYPING_MS) ev.preventDefault();
      return;
    }
    on = id;
    typed = ev.timeStamp;
    let said = '';
    if (ctrl.lifted()) { ctrl.dropLift(true); said = noteText(); }
    const words = ctrl.rawSection?.blocks.find((b) => b.id === id);
    const node = id && !other ? selectionFocusTarget(canvas, id, null) : null;
    if (node && words && words.type !== 'form' && words.binding == null && deepActiveElement(canvas) === node
      && starterWords(words).size && open(node, 'Enter') && deepActiveElement(canvas) !== node) {
      on = ''; // the letter lands in the field that has focus now
      return;
    }
    const bound = boundNote(words, ctrl.pointerContext(id)?.fields);
    const note = `${said && `${said.replace(/\.?$/, '.')} `}Nothing was typed. ${howTo(words, bound, !!other)}`;
    if (!noteText().endsWith(note)) sayKey(canvas, note);
  });
}
