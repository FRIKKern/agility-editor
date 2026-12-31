// Where no paragraph can follow, Enter in a heading, a caption or a button's words saves them and leaves the block
// chosen. So does an Undo that can't tell where the author was, and a Backspace that takes the first paragraph away. A
// press can hit a block too, when it was meant for a field that moved. No text is open then, so whoever writes on is
// told of the letters, and of words that are pasted, that they were not written, and what to do. On a locked page Enter
// opens nothing, so nothing is said: a press there says why it can't be edited (one-click.js), and that stays.
// When the page couldn't be drawn after Enter, the chosen block isn't on the screen and the canvas has the focus
// (canvas-writing.js). The letters are told of there too.
// What they type is gathered in one sentence, so that no letter takes away the one before it. The first is read out,
// and all of them once the author stops, wherever they are by then.
// When somebody else's step or an Undo took the text away, the author may not have seen it. The canvas has
// the focus then, if it was in the text and no block is chosen, or the chosen one was deleted (`#focusSelected` in
// bp-agility.js). Undo, Redo and a trip to the panel begin a new sentence.
import { deepActiveElement, isTextInput, liveBlock, selectionFocusTarget } from '../canvas/canvas-focus.js';
import { putSaid, saidPlace, sayIn } from '../chrome/said-place.js';
import { startAt } from '../ops/paragraph-edit.js';
import { apple } from './edit-hint.js';
import { MODIFIERS } from './key-run.js';
import { keySaid, noteOf, sayKey } from './key-note.js';
import { pasteWords } from './paste-words.js';

/** Where the author's own key closed the text they wrote in, or the page was pressed, and nothing but letters and
 * commands has come since. A press that opens a text is here too: whether one is open is looked at for each letter.
 * @type {WeakSet<HTMLElement>} */
const closed = new WeakSet();
/** What is typed while no text is open, until the author presses, opens a text or uses a key with a name. The focus can
 * be on the canvas itself then. `heard`: what was read out of it at once. `stops`: when the author does, all of it is.
 * @typedef {{ row: string, heard: string, stops?: ReturnType<typeof setTimeout> }} Row
 * @type {WeakMap<HTMLElement, Row>} */
const gathered = new WeakMap();
/** The editors whose Undo and Redo are followed. @type {WeakSet<Element>} */ const followed = new WeakSet();
/** The next letter is the first of a row, and is read out. @param {HTMLElement} canvas */
function newRow(canvas) {
  const editor = canvas.parentElement;
  gathered.set(canvas, { row: '', heard: '' });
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
 * @param {string} [seen] what is drawn of it @returns {[string, string, import('../chrome/said-fit.js').Fewer]} */
export const wasNot = (what, seen = what) => [`${what} was not written: no text was open.`, `${seen} was not written.`,
  { shown: `${seen} was not written: no text was open.`, lost: true }];
const quoted = (/** @type {string} */ words) => `“${words.replace(/\s+/g, ' ')}”`;
/** So many letters are drawn, the last ones: a whole page that is pasted would cover the text. */ const MOST = 300;
const drawn = (/** @type {string} */ what) => what.length > MOST + 2
  ? `“…${what.slice(startAt(what, what.length - MOST - 1))}` : what;
/** The author has stopped, in ms after a letter. */ const STOPS = 1500;
/** Only read out. @type {WeakMap<HTMLElement, HTMLElement>} */ const voices = new WeakMap();
/** Reads out a whole row, also when something else has its place in the bar. Without a bar each letter was read.
 * @param {HTMLElement} canvas @param {string} what */
function readRow(canvas, what) {
  const editor = canvas.parentElement, voice = voices.get(canvas) ?? canvas.ownerDocument.createElement('p');
  voices.set(canvas, voice);
  if (!saidPlace(editor)?.contains(voice) && !putSaid(editor, [voice], 'stands', { speaks: () => false })) return;
  const now = keySaid(canvas);
  sayIn(voice, now.startsWith(what) ? now : wasNot(what)[0]);
}

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl */
export function sayLetters(canvas, ctrl) {
  /** Whether a letter has come since the text closed. */ let writes = false;
  // Enter on several blocks left the author without a text.
  let group = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */ let reading;
  // A drop's wait and its answer need the key note. Refused typing can stand beside it in the same bar.
  /** @type {HTMLElement | undefined} */ let line;
  /** @type {HTMLElement | undefined} */ let message;
  const advice = 'Choose one block to write in.';
  // The bar gathers words for 50 ms. Let a quick answer speak first, and cancel obsolete advice independently.
  const read = () => {
    reading = undefined;
    if (ctrl.isReadOnly()) {
      if (line?.textContent === advice) sayIn(line, '');
      if (keySaid(canvas) === advice) sayIn(noteOf(canvas).note, '');
      return;
    }
    const aloud = saidPlace(canvas.parentElement)?.parentElement?.querySelector('[data-slot=agility-said-aloud]');
    if (!aloud) return;
    const one = canvas.ownerDocument.createElement('p');
    one.textContent = advice;
    aloud.append(one);
    message = one;
    setTimeout(() => one.remove(), 2000);
  };
  const update = (keep = false) => {
    if (reading !== undefined) {
      clearTimeout(reading);
      reading = keep ? setTimeout(read, 50) : undefined;
    }
    if (keep) return;
    group = false;
    message?.remove();
    message = undefined;
    if (line?.textContent) sayIn(line, '');
  };
  /** @param {string} text @param {Parameters<typeof sayKey>[2]} [how] */
  const feedback = (text, how = {}) => {
    const editor = canvas.parentElement;
    if (group && noteOf(canvas).reply && keySaid(canvas) && saidPlace(editor)) {
      if (!line) {
        line = canvas.ownerDocument.createElement('p');
        line.style.margin = '0';
        putSaid(editor, [line], 'unsaved', { fits: true });
      }
      line.toggleAttribute('data-quiet', !!how.quiet);
      sayIn(line, text, how);
      if (!how.quiet) update(true);
    } else sayKey(canvas, text, how);
  };
  /** @param {string} what @param {boolean} [quiet] */
  const tell = (what, quiet = false) => {
    const seen = drawn(what), all = ' was not written: no text is open. Choose a text and press Enter to write.';
    feedback(what + all, { shown: seen + all, short: `${seen} was not written: no text is open.`, lost: true,
      beside: true, quiet, later: () => wasNot(what, seen) });
  };
  /** Tells of `words`, after those before them. A letter that is composed has no name yet, and is “…” among them.
   * After a dead key the next letter has its sign, and takes that place.
   * @param {string} words '' for a letter that is composed @param {string} name what is said of it alone
   * @param {boolean} [dead] */
  const add = (words, name, dead = false) => {
    if (!gathered.has(canvas)) newRow(canvas);
    const all = /** @type {Row} */ (gathered.get(canvas));
    const row = words ? all.row + words : `${all.row.replace(/…$/, '')}…`, seen = row.trim();
    const what = /^…?$/.test(seen) ? name : quoted(seen);
    tell(what, !!all.heard);
    if (!dead) all.row = row;
    all.heard ||= what;
    clearTimeout(all.stops);
    if (what !== all.heard) all.stops = setTimeout(readRow, STOPS, canvas, what);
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
    || ((onCanvas(ev) || ((closed.has(canvas) || group) && ev.target === liveBlock(canvas, ev.target)))
      && !deepActiveElement(canvas)?.matches('[data-slot="agility-text"]')));
  canvas.addEventListener('pointerdown', () => {
    group = false;
    gathered.delete(canvas);
    writes = false; // Space right after it picks the block up, whatever was typed before
    closed.add(canvas);
  });
  // The author goes on to the panel. A page that is drawn again, or a window that is left, takes the focus to nowhere.
  canvas.addEventListener('focusout', ({ relatedTarget: next }) => {
    if (!next || canvas.contains(/** @type {Node} */ (next))) return;
    update();
    if (!gathered.has(canvas)) return;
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
    // Space after Enter on a group picks it up. Like other named keys it writes nothing.
    if (!composed && ((key === ' ' && group) || [...key].length !== 1)) {
      if (key !== 'Enter') update();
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
    if (!nowhere(ev)) return;
    const words = pasteWords(ev).trim();
    if (words) add(words, quoted(words));
  });
  return (/** @type {boolean} */ repeat) => {
    if (repeat || ctrl.lifted() || ctrl.isReadOnly() || ctrl.selected.length < 2) return;
    group = true;
    const entry = noteOf(canvas);
    if (entry.advice) return;
    feedback(advice, { beside: true, quiet: 'advice' });
    entry.advice = update;
    reading = setTimeout(read, 50);
  };
}
