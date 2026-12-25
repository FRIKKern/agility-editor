// Where no paragraph can follow, Enter in a heading, a caption or a button's words saves them and leaves the block
// chosen. So does an Undo that can't tell where the author was, and a Backspace that takes the first paragraph away. A
// press can hit a block too, when it was meant for a field that moved. No text is open then, so whoever writes on is
// told of each letter, and of words that are pasted, that they were not written, and what to do. On a locked page Enter
// opens nothing, so nothing is said: a press there says why it can't be edited (one-click.js), and that stays.
// When the page couldn't be drawn after Enter, the chosen block isn't on the screen and the canvas has the focus
// (canvas-writing.js). Each letter is told of there too.
import { isTextInput, liveBlock, selectionFocusTarget } from '../canvas/canvas-focus.js';
import { apple } from './edit-hint.js';
import { MODIFIERS } from './key-run.js';
import { sayKey } from './key-note.js';

/** Where the author's own key closed the text they wrote in, or the page was pressed, and nothing but letters and
 * commands has come since. A press that opens a text is here too: whether one is open is looked at for each letter.
 * @type {WeakSet<HTMLElement>} */
const closed = new WeakSet();
/** An Undo or Redo left the author without a text. @param {HTMLElement} canvas */
export const noText = (canvas) => { closed.add(canvas); };

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl */
export function sayLetters(canvas, ctrl) {
  /** Whether a letter has come since the text closed. */ let writes = false;
  /** @param {string} what */
  const tell = (what) => sayKey(canvas,
    `${what} was not written: no text is open. Choose a text and press Enter to write.`,
    { short: `${what} was not written: no text is open.`, beside: true });
  /** @param {Event} ev */
  const unseen = (ev) => {
    const [id] = ctrl.selected;
    return ev.target === canvas && !!id && !selectionFocusTarget(canvas, id, null);
  };
  /** Not when it opened a text without words by itself (open-samples.js). @param {Event} ev */
  const nowhere = (ev) => !ctrl.isReadOnly() && !ev.defaultPrevented && (unseen(ev) || (closed.has(canvas)
    && ev.target === liveBlock(canvas, ev.target) && !canvas.querySelector('[data-slot="agility-text"]')));
  canvas.addEventListener('pointerdown', () => {
    writes = false; // Space right after it picks the block up, whatever was typed before
    closed.add(canvas);
  });
  canvas.addEventListener('keydown', (ev) => {
    const { key } = ev, third = ev.getModifierState?.('AltGraph'), command = ev.metaKey || (ev.ctrlKey && !third);
    // After Undo and the like there is still no text open, and what is pasted comes as an event of its own.
    if (MODIFIERS.has(key) || (command && /^[yz]$/i.test(key))) return;
    if (isTextInput(ev)) {
      writes = false;
      if (!command && (key === 'Enter' || key === 'Backspace')) closed.add(canvas); else closed.delete(canvas);
      return;
    }
    if (command) return;
    // One that is composed has no name yet.
    const composed = key === 'Dead' || ev.keyCode === 229;
    // A key with a name writes nothing, wherever the focus is.
    if (!composed && [...key].length !== 1) {
      closed.delete(canvas);
      return;
    }
    // Alt and a letter is a command, as for a menu. On a Mac it writes a sign, as AltGr does elsewhere.
    if (ev.altKey && !third && !apple(canvas.ownerDocument.defaultView?.navigator?.platform ?? '')) return;
    // Space right after Enter picks the block up, as ever. Between letters it is one of them, and
    // so it is when the block can't be seen: nobody picks that up.
    if (key === ' ' && !writes && !unseen(ev)) return;
    if (!nowhere(ev)) return;
    // It was the first of the words: the letter after it ends the lift, and what is said of the letter comes last.
    if (ctrl.lifted()) ctrl.dropLift();
    if (key === ' ') ev.preventDefault();
    writes = true;
    tell(composed ? 'That letter' : key === ' ' ? 'That space' : `“${key}”`);
  });
  canvas.addEventListener('paste', (ev) => {
    const words = ev.clipboardData?.files?.length ? '' : ev.clipboardData?.getData('text/plain').trim();
    if (words && nowhere(ev)) tell(`“${words.length > 40 ? `${words.slice(0, 40)}…` : words}”`);
  });
}
