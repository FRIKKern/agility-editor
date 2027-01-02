// Joins an open text with the one above or below it, as join-plan.js says, and puts the caret where the two meet. Or
// puts the lines that were pasted in it on the page (paste-plan.js), and the caret after the last. Or changes what is
// marked over several texts (across-change.js).
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { FORM } from '../canvas/open-form.js';
import { NO } from '../canvas/refused-text.js';
import { gapBetween } from '../canvas/split-gap.js';
import { across } from './across-change.js';
import { notChanged } from './across-keys.js';
import { joinPlan, notDone } from './join-plan.js';
import { sayNo } from './key-note.js';
import { pastePlan } from './paste-plan.js';

/** @typedef {import('./join-plan.js').Open} Open */
/** @typedef {import('./join-plan.js').Side} Side */
/** @typedef {import('./join-plan.js').Change} Change */

/** What an open text needs to be joined with another. `text`: the one that is open, as it is now.
 * @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {() => Open} text */
export function joiner(canvas, ctrl, text) {
  const plan = (/** @type {Side} */ side, /** @type {string} */ raw) => {
    const section = ctrl.rawSection;
    return section && joinPlan(section, ctrl.activeFrame(), text(), raw, side,
      (...where) => gapBetween(canvas, ...where));
  };
  const paste = (/** @type {string} */ value, /** @type {string[]} */ tail,
    /** @type {import('../canvas/text-edit.js').TextEdit['pasted']} */ pasted) => {
    const section = ctrl.rawSection;
    if (!section || !pasted) return null;
    try { return pastePlan(section, text(), value, tail, pasted, pasted.at); } catch { return NO; }
  };
  const say = (/** @type {Change} */ side, /** @type {string} */ why, words = '') => {
    const [all, short] = side === 'across' ? notChanged(why, words) : notDone(why, side, words);
    sayNo(canvas, all, short, true);
  };
  /** Whether the other text is open too, as one with words that were refused. They would take the place of both.
   * @param {string | undefined} id */
  const isOpen = (id) => [...canvas.querySelectorAll(`[data-slot="agility-text"], ${FORM}`)].some((part) =>
    !part.contains(deepActiveElement(canvas)) && part.closest('[data-block-id]')?.getAttribute('data-block-id') === id);
  return {
    notDone: say,
    across: across(ctrl, text, isOpen),
    /** @param {Side} side @param {string} raw */
    joins(side, raw) {
      const how = plan(side, raw);
      const why = how && (typeof how === 'string' ? how : isOpen(how.other) ? 'unsaved' : '');
      if (why) say(side, why);
      return why === '';
    },
    /** @param {Change} side @param {string} raw @param {import('../canvas/text-edit.js').TextEdit} edit
     * @param {{ goesOn: (to: string, how: 'end' | 'draft') => void, current: (to: string) => HTMLElement | null,
     *   open: (node: HTMLElement, how: 'end' | 'draft') => boolean, notDrawn: (to: string) => void }} how
     * @param {string[]} tail
     * @returns {string | Promise<string>} why not, or '' */
    join(side, raw, edit, { goesOn, current, open, notDrawn }, tail) {
      const now = side === 'across' ? /** @type {import('./across-plan.js').Across | string} */ (edit.replaces?.plan())
        : side === 'pasted' ? paste(raw, tail, edit.pasted) : plan(side, raw);
      if (!now) return NO;
      if (typeof now === 'string') return now;
      // What is marked across texts is planned anew where it had to wait. The open text shows all of it already.
      const marked = side === 'across' ? /** @type {import('./across-plan.js').Across} */ (now) : undefined;
      const rest = marked ? '' : now.rest, how = marked?.mode ?? 'end';
      if (marked && marked.pieces.join('\n') !== raw) return 'changed';
      const { ops, to, at, front, typed, caret } = now, was = edit.ids;
      const land = () => {
        const node = current(to);
        if (!node) notDrawn(to);
        else if (deepActiveElement(canvas) === node && open(node, how)) {
          /** @type {HTMLTextAreaElement} */ (deepActiveElement(canvas)).setSelectionRange(at, at);
        }
      };
      if (!ops.length) {
        ctrl.focusBlock(to);
        land();
        return '';
      }
      goesOn(to, how);
      // What is written before the app has answered stands among the words of both.
      const on = edit.goOn;
      edit.goOn = (more) => on?.(Object.assign(more, { was: front + more.was + rest, text: front + more.text + rest,
        from: more.from + front.length, to: more.to + front.length, cuts: more.cuts.map((cut) => cut + front.length),
        front })) ?? false;
      edit.ids = now.ids ?? [to];
      edit.front = front;
      const step = marked?.step ?? (side === 'pasted' ? `Pasted ${tail.length + 1} paragraphs` : 'Joined texts');
      const why = ctrl.applyText(ops, step, /** @type {any} */ ({ after: [to], focus: false, typed, caret,
        report(/** @type {unknown} */ error) { if (!error && !edit.late?.()) land(); } }));
      const over = (/** @type {string} */ no) => {
        if (no) [edit.ids, edit.front] = [was, undefined];
        return no;
      };
      return typeof why === 'string' ? over(why) : why.then(over);
    },
  };
}
