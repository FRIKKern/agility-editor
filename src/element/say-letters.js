// Where no paragraph can follow, Enter in a heading, a caption or a button's words saves them and leaves the block
// chosen. So does an Undo that can't tell where the author was, and a Backspace that takes the first paragraph away. A
// press can hit a block too, when it was meant for a field that moved. No text is open then, so whoever writes on is
// told of the letters, and of words that are pasted, that they were not written, and what to do. On a locked page Enter
// opens nothing, so nothing is said: a press there says why it can't be edited (one-click.js), and that stays.
// When the page couldn't be drawn after Enter, the chosen block isn't on the screen and the canvas has the focus
// (canvas-writing.js). The letters are told of there too.
// What they type is gathered in one sentence, so that no letter takes away the one before it, and only the first is
// read out. When somebody else's step or an Undo took the text away, the author may not have seen it. The canvas has
// the focus then, if it was in the text and no block is chosen, or the chosen one was deleted (`#focusSelected` in
// bp-agility.js). Undo, Redo and a trip to the panel begin a new sentence.
import { deepActiveElement, isTextInput, liveBlock, selectionFocusTarget } from '../canvas/canvas-focus.js';
import { apple } from './edit-hint.js';
import { MODIFIERS } from './key-run.js';
import { sayKey } from './key-note.js';

/** Where the author's own key closed the text they wrote in, or the page was pressed, and nothing but letters and
 * commands has come since. A press that opens a text is here too: whether one is open is looked at for each letter.
 * @type {WeakSet<HTMLElement>} */
const closed = new WeakSet();
/** What is typed while no text is open, until the author presses, opens a text or uses a key with a name. The focus can
 * be on the canvas itself then. `heard`: some of it was read out.
 * @type {WeakMap<HTMLElement, { row: string, heard: boolean }>} */
const gathered = new WeakMap();
/** The editors whose Undo and Redo are followed. @type {WeakSet<Element>} */ const followed = new WeakSet();
/** The next letter is the first of a row, and is read out. @param {HTMLElement} canvas */
function newRow(canvas) {
  const editor = canvas.parentElement;
  gathered.set(canvas, { row: '', heard: false });
  if (!editor || followed.has(editor)) return;
  followed.add(editor);
  // By key or button, and once an app has answered: the author may think that there is a text again.
  editor.addEventListener('bp-agility:ops', (ev) => {
    if (gathered.has(canvas) && /** @type {CustomEvent} */ (ev).detail?.history) newRow(canvas);
  });
}
/** The author is left without a text, as by an Undo or Redo. @param {HTMLElement} canvas */
export const noText = (canvas) => {
  closed.add(canvas);
  newRow(canvas);
};
/** What stands of it when the author has gone on: a text can be open by then. @param {string} what
 * @returns {[string, string]} */
export const wasNot = (what) => [`${what} was not written: no text was open.`, `${what} was not written.`];
/** @param {string} words */
const quoted = (words) => `“${words.length > 40 ? `${words.slice(0, 40)}…` : words}”`;

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl */
export function sayLetters(canvas, ctrl) {
  /** Whether a letter has come since the text closed. */ let writes = false;
  /** @param {string} what @param {boolean} [quiet] */
  const tell = (what, quiet = false) => sayKey(canvas,
    `${what} was not written: no text is open. Choose a text and press Enter to write.`,
    { short: `${what} was not written: no text is open.`, beside: true, quiet, later: () => wasNot(what) });
  /** Tells of `words`, after those before them. A letter that is composed has no name yet, and is “…” among them.
   * After a dead key the next letter has its sign, and takes that place.
   * @param {string} words '' for a letter that is composed @param {string} name what is said of it alone
   * @param {boolean} [dead] */
  const add = (words, name, dead = false) => {
    if (!gathered.has(canvas)) newRow(canvas);
    const all = /** @type {{ row: string, heard: boolean }} */ (gathered.get(canvas));
    const row = words ? all.row + words : `${all.row.replace(/…$/, '')}…`, seen = row.trim();
    tell(/^…?$/.test(seen) ? name : quoted(seen), all.heard);
    if (!dead) all.row = row;
    all.heard = true;
  };
  /** @param {Event} ev */
  const unseen = (ev) => {
    const [id] = ctrl.selected;
    return ev.target === canvas && !!id && !selectionFocusTarget(canvas, id, null);
  };
  /** The text went away, and no block has the focus. @param {Event} ev */
  const onCanvas = (ev) => ev.target === canvas && gathered.has(canvas);
  /** Not when it opened a text without words by itself (open-samples.js). One that was refused can be open elsewhere.
   * @param {Event} ev */
  const nowhere = (ev) => !ctrl.isReadOnly() && !ev.defaultPrevented && (unseen(ev)
    || ((onCanvas(ev) || (closed.has(canvas) && ev.target === liveBlock(canvas, ev.target)))
      && !deepActiveElement(canvas)?.matches('[data-slot="agility-text"]')));
  canvas.addEventListener('pointerdown', () => {
    gathered.delete(canvas);
    writes = false; // Space right after it picks the block up, whatever was typed before
    closed.add(canvas);
  });
  // The author goes on to the panel. A page that is drawn again, or a window that is left, takes the focus to nowhere.
  canvas.addEventListener('focusout', ({ relatedTarget: next }) => {
    if (!gathered.has(canvas) || !next || canvas.contains(/** @type {Node} */ (next))) return;
    newRow(canvas);
    writes = false;
  });
  canvas.addEventListener('keydown', (ev) => {
    const { key } = ev, third = ev.getModifierState?.('AltGraph'), command = ev.metaKey || (ev.ctrlKey && !third);
    // After Undo and the like there is still no text open, and what is pasted comes as an event of its own.
    if (MODIFIERS.has(key) || (command && /^[yz]$/i.test(key))) return;
    if (isTextInput(ev)) {
      writes = false;
      gathered.delete(canvas);
      if (!command && (key === 'Enter' || key === 'Backspace')) closed.add(canvas); else closed.delete(canvas);
      return;
    }
    if (command) return;
    // One that is composed has no name yet.
    const composed = key === 'Dead' || ev.keyCode === 229;
    // A key with a name writes nothing, wherever the focus is.
    if (!composed && [...key].length !== 1) {
      closed.delete(canvas);
      gathered.delete(canvas);
      return;
    }
    // Alt and a letter is a command, as for a menu. On a Mac it writes a sign, as AltGr does elsewhere.
    if (ev.altKey && !third && !apple(canvas.ownerDocument.defaultView?.navigator?.platform ?? '')) return;
    // Space right after Enter picks the block up, as ever. Between letters it is one of them, and
    // so it is when the block can't be seen, or none has the focus: nobody picks that up.
    if (key === ' ' && !writes && !unseen(ev) && !onCanvas(ev)) return;
    if (!nowhere(ev)) return;
    // It was the first of the words: the letter after it ends the lift, and what is said of the letter comes last.
    if (ctrl.lifted()) ctrl.dropLift();
    if (key === ' ') ev.preventDefault();
    writes = true;
    if (composed) add('', 'That letter', key === 'Dead');
    else add(key, key === ' ' ? 'That space' : quoted(key));
  });
  canvas.addEventListener('paste', (ev) => {
    const words = ev.clipboardData?.files?.length ? '' : ev.clipboardData?.getData('text/plain').trim();
    if (words && nowhere(ev)) add(words, quoted(words));
  });
}
