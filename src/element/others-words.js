// Somebody else changes the very text that is open. The author keeps writing where they are, and hears it at once. If
// they had written nothing, the new words are in the text, with the caret where it was among them. If they had, their
// own words stay, and the two are never mixed: finishing the text is refused once, with the reason, and only when they
// finish it again do their words take the place of the others'.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { added, alike } from '../canvas/changed-words.js';
import { cleanText } from '../canvas/clean-text.js';
import { marksChanged, otherMarks } from '../canvas/marked-words.js';
import { NOT_HERE } from '../canvas/refused-text.js';
import { openWords, storedRuns, textField } from '../canvas/text-host.js';
import { stepName } from '../model/block-said.js';
import { sayKey, sayLost } from './key-note.js';
import { standsBelow } from './new-paragraphs.js';
import { tellsNotSaved } from './not-saved.js';
import { CLOSED, FILLED, KEY_WAITS, NOT_NOW, notWritten, WORDS_WAIT } from './one-click-said.js';
import { noText } from './say-letters.js';

export { comesBack, LOCKED, UNSAVED } from '../canvas/refused-text.js';

/** @typedef {import('../canvas/text-edit.js').TextEdit} TextEdit */

const CHANGED = 'Somebody else changed this text', TAP = 'Tap text, then outside, to replace their words.';
/** What the author is told, and in fewer words. It never waits for lost words to be read.
 * @type {Record<string, [string, import('../chrome/said-fit.js').Fewer]>} */
export const TOLD = {
  kept: [`${CHANGED}. Your own words are still here.`,
    { beside: true, short: 'Changed by somebody else. Your words are here.' }],
  taken: [`${CHANGED}. Their words are here now.`, { beside: true, short: `${CHANGED}.` }],
  asks: [`${CHANGED}. Esc once more puts your words in place of theirs.`,
    { beside: true, keys: true, short: 'Esc once more replaces their words.', touch: TAP }],
  back: [`${CHANGED}. Go back into it and press Esc to put your words in place of theirs.`,
    { beside: true, keys: true, short: 'Press Esc in the text to replace their words.', touch: TAP }],
  closed: [`${CHANGED}, and it can’t be written in here now.`,
    { beside: true, short: 'Changed by somebody else. Can’t be edited now.' }],
  gone: ['Somebody else deleted this text.', { beside: true }],
};
/** What stands of `taken` when the author has gone on: there "this text" would be another one. @param {string} name
 * @returns {[string, string]} */
export const takenFrom = (name) => [`Somebody else changed the text in ${name}. Their words are there now.`,
  `Changed by somebody else: ${name}.`];
/** Why it isn't finished. The text adds that the words are still there, and how to go on. */
const REFUSED = `${CHANGED[0].toLowerCase()}${CHANGED.slice(1)}, and yours would take the place of theirs`;

/** Where the caret at `at` in `was` stands in `now`: before the same words, or right after what is new.
 * @param {string} was @param {string} now @param {number} at */
function placeIn(was, now, at) {
  const { head, tail } = alike(was, now);
  return at <= head ? at : now.length - Math.min(tail, was.length - at);
}

/** The words the open text of `block` starts with, with the line ends a text box gives them, so that only what somebody
 * wrote is a difference. @param {import('../model/types.js').Block} block
 * @param {string} field @returns {string} */
export const wordsIn = (block, field) => openWords(block, field) ?? '';

/** Why the text of block `id`, which is there, takes no letters. As it is now: the app may have changed it since the
 * step was sent. @param {ReturnType<typeof import('./controller.js').createController>} ctrl @param {string} id
 * @param {string} [other] what is said when it isn't filled from a field, and the page isn't locked */
export const whyShut = (ctrl, id, other = NOT_NOW) =>
  ctrl.rawSection?.blocks.find((each) => each.id === id)?.binding != null ? FILLED
    : ctrl.isReadOnly() ? NOT_NOW : other;

/** Why words aren't taken while a late app has a step to answer: they are sent again by themselves after it. */
export const BUSY = 'a save is still in progress';
/** What is said of words that weren't stored goes once they are. @param {HTMLElement} canvas @param {TextEdit} edit */
function clearsAlert(canvas, edit) {
  const { say, commit } = edit;
  let last = '';
  tellsNotSaved(canvas, edit);
  edit.over = () => {
    const alert = canvas.parentElement?.querySelector('[data-slot="agility-status"]');
    if (last && alert?.textContent === last) say('');
    last = '';
  };
  const over = (/** @type {string} */ why) => {
    if (!why) edit.over?.();
    // Sent again, they close the text, and no key of the author's did it.
    if (!why && edit.waits) noText(canvas);
    edit.waits = why === BUSY;
    return why;
  };
  edit.say = (text) => say(last = text);
  edit.commit = (...args) => {
    const why = commit(...args);
    return typeof why === 'string' ? over(why) : why.then(over);
  };
}

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {string} id the block @param {string | null} field null for a new paragraph below it, which nobody else has
 * @param {Omit<TextEdit, 'stays' | 'draw' | 'page' | 'asks' | 'held' | 'lost'>} opened
 * @param {(to: string) => void} moved the new paragraph stands below another block now @returns {TextEdit} */
export function meetOthers(canvas, ctrl, id, field, opened, moved) {
  const edit = /** @type {TextEdit} */ (Object.assign(opened, {
    page: () => ctrl.rawSection, asks: () => ctrl.busy() || !!ctrl.writing,
    held: (words) => sayKey(canvas, ...(words ? WORDS_WAIT : KEY_WAITS)),
    // The words before them are in the page, or were. The reason is true after an Undo too. Whoever writes on is told.
    lost({ was, text, to }) {
      noText(canvas);
      const letters = added(was, text, to);
      if (letters) sayLost(canvas, ...notWritten(letters, edit.shutOut ?? CLOSED));
    },
  }));
  clearsAlert(canvas, edit);
  // A new number only when the page is replaced: an agent's step isn't another page.
  const pageOf = () => ctrl.history().page, page = pageOf(), { commit } = edit;
  // The page's own Undo is taken (kept-text.js), and the text closes as it is drawn.
  let closing = false;
  const draw = () => /** @type {any} */ (canvas.parentElement)?.refreshValues();
  const same = () => page === pageOf() && ctrl.hasBlock(id);
  if (!field) {
    const stands = standsBelow(ctrl, id, (to) => { id = to; moved(to); });
    return Object.assign(edit, { draw, stays: () => stands() && !closing, below: () => id,
      undone() { closing = true; }, again() { closing = false; },
      // The next Enter goes on from the block that is chosen.
      redrawn(/** @type {HTMLElement} */ box) {
        if (deepActiveElement(canvas) === box && !ctrl.selected.includes(id)) ctrl.setSelection([id]);
      },
      commit: (/** @type {Parameters<TextEdit['commit']>} */ ...args) => { stands(); return commit(...args); } });
  }
  /** What the page has for this text now; null when it can't be written here any more. */
  const stored = () => {
    const block = same() ? ctrl.rawSection?.blocks.find((each) => each.id === id) : undefined;
    return block && block.binding == null && textField(block) === field ? wordsIn(block, field) : null;
  };
  /** The same with their marks, if it has any. */
  const runsNow = () => storedRuns(ctrl.rawSection?.blocks.find((each) => each.id === id));
  /** Whether somebody else has changed the words, or only their marks. @param {string | null} now */
  const newer = (now) => now !== edit.words || (now !== null && otherMarks(runsNow(), edit.runs));
  const say = (/** @type {string} */ what) => {
    const [text, how] = TOLD[what], theirs = stored();
    // For as long as the text has their words.
    const later = () => theirs !== null && stored() === theirs
      ? takenFrom(stepName(ctrl.rawSection?.blocks.find((each) => each.id === id))) : null;
    sayKey(canvas, text, what === 'taken' ? { ...how, later } : how);
  };
  let told = false;
  /** What the author's own Undo made of the text: no words of somebody else. @type {string | null} */ let own = null;
  /** Whether somebody else has changed the text since it was told of. @param {string | null} now @param {boolean} mine
   * the author has written */
  const heard = (now, mine) => {
    if (now === null || !newer(now) || (closing && now === own)) return false;
    edit.words = now;
    edit.runs = runsNow();
    own = null;
    // Closed without a step, it still shows what it was opened on.
    edit.closed = draw;
    told = false;
    edit.met = mine;
    if (mine) edit.changed?.();
    else {
      // The page has its words now, whoever put them there.
      edit.over?.();
      edit.shut?.();
    }
    return true;
  };
  return Object.assign(edit, {
    draw, undoes: () => page === pageOf(),
    stays() {
      const now = stored();
      if (newer(now)) edit.refused = undefined; // sent again, it would take the place of theirs
      return now !== null && !closing;
    },
    /** @param {HTMLTextAreaElement} box */
    redrawn(box) {
      const was = edit.words, now = stored(), before = { runs: runsNow() };
      // Written by the author, and not the same as the others wrote.
      const mine = (box.value !== was || marksChanged(box, edit)) && (box.value !== now || marksChanged(box, before));
      if (!heard(now, mine)) return;
      if (!edit.met) box.title = '';
      if (!edit.met && (box.value !== now || edit.runs || marksChanged(box, edit))) {
        const marks = [box.selectionStart, box.selectionEnd], marked = was.slice(marks[0], marks[1]);
        const [from, to] = marks.map((at) => placeIn(was, now, at));
        // What the author marked is replaced by their next letter. New words must not go with it.
        const start = now.slice(from, to) === marked ? from : to;
        if (edit.marks) edit.marks.renew(now, edit.runs, start, to);
        else {
          box.value = now;
          box.setSelectionRange(start, to);
        }
      }
      say(edit.met ? 'kept' : 'taken');
    },
    undone() {
      closing = true;
      own = stored();
    },
    again() {
      // The Undo is on the page, and the words written since weren't taken: the text goes on from what the Undo made.
      if (closing) edit.words = own ?? edit.words;
      closing = false;
    },
    returned() { if (told) edit.met = false; },
    /** @param {string} value @param {boolean} [advance] @param {string[]} [tail]
     * @param {boolean} [asked] by key, in the text itself
     * @param {import('../canvas/marked-words.js').Marked} [marked] */
    commit(value, advance, tail, asked, marked) {
      const now = stored(), mine = !!tail?.length || value !== cleanText(edit.words, edit.multiline)
        || otherMarks(marked?.[0], edit.runs);
      // The page waits to be drawn until a composed letter is done, and the author can be out of the text before that.
      const differs = mine && now !== null && newer(now)
        && (value !== cleanText(now, edit.multiline) || otherMarks(marked?.[0], runsNow()));
      const late = heard(now, differs);
      if (late && !mine) {
        say('taken');
        return '';
      }
      const changed = late ? differs || !!tail?.length : mine;
      if (now === null && page === pageOf() && !closing) {
        if (changed && same()) return NOT_HERE;
        if (!changed) {
          say(same() ? 'closed' : 'gone');
          noText(canvas); // whoever writes on hears that too
        }
      }
      if (edit.met && changed && page === pageOf() && !(told && asked)) {
        told = true;
        say(asked ? 'asks' : 'back');
        return REFUSED;
      }
      edit.met = false;
      return commit(value, advance, tail, asked, marked);
    },
  });
}
