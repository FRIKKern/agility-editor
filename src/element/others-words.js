// Somebody else changes the very text that is open. The author keeps writing where they are, and hears it at once. If
// they had written nothing, the new words are in the text, with the caret where it was among them. If they had, their
// own words stay, and the two are never mixed: finishing the text is refused once, with the reason, and only when they
// finish it again do their words take the place of the others'.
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

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {string} id the block @param {string | null} field null for a new paragraph below it, which nobody else has
 * @param {Omit<TextEdit, 'stays' | 'draw'>} opened @returns {TextEdit} */
export function meetOthers(canvas, ctrl, id, field, opened) {
  const { epoch } = ctrl, { commit } = opened, edit = /** @type {TextEdit} */ (opened);
  const same = () => epoch === ctrl.epoch && ctrl.hasBlock(id);
  if (!field) return Object.assign(edit, { stays: same });
  /** What the page has for this text now; null when it can't be written here any more. */
  const stored = () => {
    const block = same() ? ctrl.rawSection?.blocks.find((each) => each.id === id) : undefined;
    return block && block.binding == null && textField(block) === field ? wordsIn(block, field) : null;
  };
  const say = (/** @type {string} */ what) => sayKey(canvas, ...TOLD[what]);
  const draw = () => /** @type {any} */ (canvas.parentElement)?.refreshValues();
  let told = false;
  return Object.assign(edit, {
    draw,
    stays() {
      const now = stored();
      if (now !== edit.words) edit.refused = undefined; // sent again, it would take the place of theirs
      return now !== null;
    },
    /** @param {HTMLTextAreaElement} box */
    redrawn(box) {
      const was = edit.words, now = stored();
      if (now === null || now === was) return;
      edit.words = now;
      // Closed without a step, it still shows what it was opened on.
      edit.closed = draw;
      told = false;
      edit.met = box.value !== was && box.value !== now;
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
      const changed = value !== edit.words.trim();
      if (stored() === null && epoch === ctrl.epoch) {
        if (changed && same()) return NOT_HERE;
        if (!changed) {
          say(same() ? 'closed' : 'gone');
          noText(canvas); // whoever writes on hears that too
        }
      }
      if (edit.met && changed && !(told && asked)) {
        told = true;
        say('asks');
        return REFUSED;
      }
      edit.met = false;
      return commit(value, advance, tail);
    },
  });
}
