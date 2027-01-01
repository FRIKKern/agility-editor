// Changes what is marked over several texts (select-across.js) as across-plan.js says. The open text sends the step, as
// it does when two texts are joined (join-texts.js): until an app has answered it shows the words as they will be, and
// takes letters. What the author saw marked is compared with the page first, for somebody else can have changed it.
import { added } from '../canvas/changed-words.js';
import { editOf } from '../canvas/kept-text.js';
import { LOCKED, NO } from '../canvas/refused-text.js';
import { notChanged } from './across-keys.js';
import { acrossPlan } from './across-plan.js';
import { sayNo } from './key-note.js';
import { BUSY } from './others-words.js';
import { paragraphsOf } from './paste-words.js';

/** @typedef {import('./across-plan.js').Marking} Marking */
/** @typedef {import('./across-plan.js').Across} Across */
/** A change on its way. `raw`: the words of the open text before it, and `at` the letter the drag began before. `plan`:
 * what it does to the page as it is now. `lost`: what the author wrote, in the words that weren't taken.
 * @typedef {{ raw: string, at: number, plan: () => Across | string, lost: (words: string, caret: number) => string
 *   }} Replaces */

/** The blocks that are marked, from the top. @param {HTMLTextAreaElement} box @param {string[]} far
 * @param {boolean} down */
function idsOf(box, far, down) {
  const all = [box.closest('[data-block-id]')?.getAttribute('data-block-id') ?? '', ...far];
  return (down ? all : all.reverse()).join('\n');
}
/** What the author sees marked now. @param {HTMLTextAreaElement} box @param {string[]} far @param {boolean} down
 * @returns {Marking['seen']} */
export const seenIn = (box, far, down) => ({ page: editOf(box)?.page?.(), ids: idsOf(box, far, down) });

/** Whether the page has anything else now where it was marked. @param {any} now @param {Marking['seen']} seen
 * @param {string} ids */
function differs(now, { page, ids: was }, ids) {
  if (was !== ids) return true;
  const words = (/** @type {any} */ of) => JSON.stringify(was.split('\n').map((id) =>
    of?.blocks.find((/** @type {any} */ block) => block.id === id)));
  return page !== now && words(page) !== words(now);
}

/** What an open text needs for it. @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {() => import('./join-plan.js').Open} text @param {(id: string) => boolean} isOpen
 * @returns {(marking: Marking, ids: string, lines: string[]) => Across | string} why it can't be */
export const across = (ctrl, text, isOpen) => (marking, ids, lines) => {
  const section = ctrl.rawSection;
  // While Agility's own page saves, the step waits for that.
  if (ctrl.isReadOnly() && !ctrl.writing) return LOCKED;
  if (ctrl.busy()) return BUSY;
  if (!section) return NO;
  if (differs(section, marking.seen, ids)) return 'changed';
  try { return acrossPlan(section, ctrl.activeFrame(), text(), marking, lines, isOpen); } catch { return NO; }
};

/** What is marked goes, and `lines` stand in its place. If that can't be, nothing is changed, and it is said.
 * @param {HTMLElement} canvas @param {{ box: HTMLTextAreaElement, at?: number, far: string[], down: boolean,
 *   to?: Marking['to'], seen: Marking['seen'] }} press @param {string[]} lines
 * @param {() => boolean} [first] comes before it, and must go well
 * @returns {(() => void) | null} sends it, once the box is the author's again */
export function changeAcross(canvas, press, lines, first = () => true) {
  const { box, at = 0, far, down, to, seen } = press, edit = editOf(box), raw = box.value;
  const ids = idsOf(box, far, down), marking = { raw, at, far: [...far], down, to, seen };
  const plan = () => edit?.across?.(marking, ids, lines) ?? (edit?.field === 'caption' ? 'picture' : 'button');
  const how = 'asks' in box.dataset ? BUSY : edit?.lines?.on ? 'unsaved' : plan();
  const why = typeof how === 'string' ? how : first() ? '' : 'clipboard';
  if (why || typeof how === 'string') {
    // It is marked as it is now, and the author is told to look.
    press.seen = seenIn(box, far, down);
    sayNo(canvas, ...notChanged(why, lines.join(' ')), true);
    return null;
  }
  return () => {
    if (!edit) return;
    const { pieces, place, rest } = how;
    edit.replaces = { raw, at, plan, lost: (words, caret) => added(rest, words, caret) };
    box.value = pieces.join('\n');
    const caret = box.value.length - pieces[pieces.length - 1].length + place;
    box.setSelectionRange(caret, caret);
    edit.send?.(true, 'across', pieces, place);
  };
}

/** What is pasted, as lines for `changeAcross`; null when there are no words in it. @param {string} words */
export function pastedLines(words) {
  const lines = paragraphsOf(words), last = lines.length - 1;
  // Only spaces: they are what was copied.
  if (!lines.length) return words && !/[\r\n]/.test(words) ? [words] : null;
  return lines.map((line, i) => i && i === last ? line.trimStart() : line);
}
