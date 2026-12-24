// Where no paragraph can follow, Enter in a heading, a caption or a button's words saves them and leaves the block
// chosen. So does an Undo that can't tell where the author was, and a Backspace that takes the first paragraph away. No
// text is open then, so whoever writes on is told of each letter, and of words that are pasted, that they were not
// written, and what to do.
import { isTextInput, liveBlock } from '../canvas/canvas-focus.js';
import { MODIFIERS } from './key-run.js';
import { sayKey } from './key-note.js';

/** Where the author's own key closed the text they wrote in, and nothing but letters and commands has come since.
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
  /** Not when it opened a text without words by itself (open-samples.js). @param {Event} ev */
  const nowhere = (ev) => closed.has(canvas) && !ev.defaultPrevented && ev.target === liveBlock(canvas, ev.target)
    && !canvas.querySelector('[data-slot="agility-text"]');
  canvas.addEventListener('pointerdown', () => { closed.delete(canvas); });
  canvas.addEventListener('keydown', (ev) => {
    const { key } = ev, command = ev.metaKey || (ev.ctrlKey && !ev.getModifierState?.('AltGraph'));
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
    if (!composed && [...key].length !== 1) closed.delete(canvas);
    // Space right after Enter picks the block up, as ever. Between letters it is one of them.
    if (key === ' ' && !writes) return;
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
