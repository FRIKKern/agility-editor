// Somebody else changes the very text that is open. The author keeps writing where they are, and hears it at once. If
// they had written nothing, the new words are in the text, with the caret where it was among them. If they had, their
// own words stay, and the two are never mixed: finishing the text is refused once, with the reason, and only when they
// finish it again do their words take the place of the others'.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { textField } from '../canvas/text-host.js';
import { fieldSource } from '../core/block-content.js';
import { figureCaption } from '../model/block-words.js';
import { alike } from './back-to-text.js';
import { sayKey } from './key-note.js';
import { noText } from './say-letters.js';

/** @typedef {import('../canvas/text-edit.js').TextEdit} TextEdit */

const CHANGED = 'Somebody else changed this text';
/** What the author is told, and in fewer words.
 * @type {Record<string, [string, import('../chrome/said-fit.js').Fewer]>} */
export const TOLD = {
  kept: [`${CHANGED}. Your own words are still here.`, { short: 'Changed by somebody else. Your words are here.' }],
  taken: [`${CHANGED}. Their words are here now.`, { short: `${CHANGED}.` }],
  asks: [`${CHANGED}. Esc once more puts your words in place of theirs.`,
    { keys: true, short: 'Esc once more replaces their words.', touch: 'Tap in the text, then outside it, to replace '
      + 'somebody else’s words.' }],
  back: [`${CHANGED}. Go back into it and press Esc to put your words in place of theirs.`,
    { keys: true, short: 'Go back into the text and press Esc to replace their words.', touch: 'Tap in the text, then '
      + 'outside it, to replace somebody else’s words.' }],
  closed: [`${CHANGED}, and it can’t be written in here now.`, { short: `${CHANGED}. It can’t be written in here.` }],
  gone: ['Somebody else deleted this text.', {}],
};
/** Why it isn't finished. The text adds that the words are still there, and how to go on. */
const NOT_HERE = 'this text can’t be written in here any more';
const REFUSED = `${CHANGED[0].toLowerCase()}${CHANGED.slice(1)}, and yours would take the place of theirs`;

/** Where the caret at `at` in `was` stands in `now`: before the same words, or right after what is new.
 * @param {string} was @param {string} now @param {number} at */
function placeIn(was, now, at) {
  const { head, tail } = alike(was, now);
  return at <= head ? at : now.length - Math.min(tail, was.length - at);
}

/** The words the open text of `block` starts with. @param {import('../model/types.js').Block} block
 * @param {string} field @returns {string} */
export const wordsIn = (block, field) => field === 'caption' ? figureCaption(block) ?? ''
  : field === 'quote' || field === 'label' ? fieldSource(block, field)
  : typeof block[field] === 'string' ? block[field] : '';

/** A new paragraph below block `id` has no block yet. When that one is deleted, nobody has deleted the paragraph: it
 * goes on below the block that stood above.
 * @param {ReturnType<typeof import('./controller.js').createController>} ctrl @param {string} id
 * @param {(to: string) => void} moved
 * @returns {() => boolean} whether it has a block to stand below */
function standsBelow(ctrl, id, moved) {
  const { epoch } = ctrl, now = () => ctrl.rawSection?.blocks.map((block) => block.id) ?? [];
  let ids = now();
  return () => {
    if (epoch !== ctrl.epoch) return false;
    const there = now(), to = ids.slice(0, ids.indexOf(id) + 1).findLast((each) => there.includes(each));
    if (to === undefined) return false;
    ids = there;
    if (to !== id) moved(id = to);
    return true;
  };
}

/** Why words aren't taken while a late app has a step to answer: they are sent again by themselves after it. */
export const BUSY = 'a save is still in progress';
/** What is said of words that weren't stored goes once they are. @param {HTMLElement} canvas @param {TextEdit} edit */
function clearsAlert(canvas, edit) {
  const { say, commit } = edit;
  let last = '';
  const over = (/** @type {string} */ why) => {
    const alert = canvas.parentElement?.querySelector('[data-slot="agility-status"]');
    if (!why && last && alert?.textContent === last) say('');
    if (!why) last = '';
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
 * @param {Omit<TextEdit, 'stays' | 'draw'>} opened @param {(to: string) => void} moved the new paragraph stands below
 * another block now @returns {TextEdit} */
export function meetOthers(canvas, ctrl, id, field, opened, moved) {
  const edit = /** @type {TextEdit} */ (opened);
  clearsAlert(canvas, edit);
  const { epoch } = ctrl, { commit } = edit;
  // An Undo that a late app hasn't answered isn't on the page yet (end-text.js).
  const undone = () => !!edit.away && !ctrl.busy();
  const same = () => epoch === ctrl.epoch && ctrl.hasBlock(id);
  if (!field) {
    const stands = standsBelow(ctrl, id, (to) => { id = to; moved(to); });
    return Object.assign(edit, { stays: () => stands() && !undone(), below: () => id,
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
  const say = (/** @type {string} */ what) => sayKey(canvas, ...TOLD[what]);
  const draw = () => /** @type {any} */ (canvas.parentElement)?.refreshValues();
  let told = false;
  /** Whether somebody else has changed the text since it was told of. @param {string | null} now @param {boolean} mine
   * the author has written */
  const heard = (now, mine) => {
    if (now === null || now === edit.words) return false;
    edit.words = now;
    // Closed without a step, it still shows what it was opened on.
    edit.closed = draw;
    told = false;
    edit.met = mine;
    return true;
  };
  return Object.assign(edit, {
    draw,
    stays() {
      const now = stored();
      if (now !== edit.words) edit.refused = undefined; // sent again, it would take the place of theirs
      return now !== null && !undone();
    },
    /** @param {HTMLTextAreaElement} box */
    redrawn(box) {
      const was = edit.words, now = stored();
      if (!heard(now, box.value !== was && box.value !== now)) return;
      if (!edit.met && box.value !== now) {
        const marks = [box.selectionStart, box.selectionEnd], marked = was.slice(marks[0], marks[1]);
        const [from, to] = marks.map((at) => placeIn(was, now, at));
        box.value = now;
        // What the author marked is replaced by their next letter. New words must not go with it.
        box.setSelectionRange(now.slice(from, to) === marked ? from : to, to);
      }
      say(edit.met ? 'kept' : 'taken');
    },
    returned() { if (told) edit.met = false; },
    /** @param {string} value @param {boolean} [advance] @param {string} [tail] @param {boolean} [asked] by key, in the
     * text itself */
    commit(value, advance, tail, asked) {
      const own = !!tail || value !== edit.words.trim(), now = stored();
      // The page waits to be drawn until a composed letter is done, and the author can be out of the text before that.
      const late = !edit.away && heard(now, own && value !== now?.trim());
      if (late && !own) {
        say('taken');
        return '';
      }
      const changed = own && (!!tail || value !== edit.words.trim());
      if (now === null && epoch === ctrl.epoch && !edit.away) {
        if (changed && same()) return NOT_HERE;
        if (!changed) {
          say(same() ? 'closed' : 'gone');
          noText(canvas); // whoever writes on hears that too
        }
      }
      if (edit.met && changed && !(told && asked)) {
        told = true;
        say(asked ? 'asks' : 'back');
        return REFUSED;
      }
      edit.met = false;
      return commit(value, advance, tail);
    },
  });
}
