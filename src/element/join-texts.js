// Joins an open text with the one above or below it, as join-plan.js says, and puts the caret where the two meet.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { FORM } from '../canvas/open-form.js';
import { NO } from '../canvas/refused-text.js';
import { joinPlan, notJoined } from './join-plan.js';
import { sayNo } from './key-note.js';

/** @typedef {import('./join-plan.js').Open} Open */
/** @typedef {import('./join-plan.js').Side} Side */

/** What an open text needs to be joined with another. `text`: the one that is open, as it is now.
 * @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {() => Open} text */
export function joiner(canvas, ctrl, text) {
  const plan = (/** @type {Side} */ side, /** @type {string} */ raw) => {
    const section = ctrl.rawSection;
    return section && joinPlan(section, ctrl.activeFrame(), text(), raw, side);
  };
  const say = (/** @type {Side} */ side, /** @type {string} */ why) => {
    const [all, short] = notJoined(why, side);
    sayNo(canvas, all, short, true);
  };
  /** Whether the other text is open too, as one with words that were refused. They would take the place of both.
   * @param {string | undefined} id */
  const isOpen = (id) => [...canvas.querySelectorAll(`[data-slot="agility-text"], ${FORM}`)].some((part) =>
    !part.contains(deepActiveElement(canvas)) && part.closest('[data-block-id]')?.getAttribute('data-block-id') === id);
  return {
    notJoined: say,
    /** @param {Side} side @param {string} raw */
    joins(side, raw) {
      const how = plan(side, raw);
      const why = how && (typeof how === 'string' ? how : isOpen(how.other) ? 'unsaved' : '');
      if (why) say(side, why);
      return why === '';
    },
    /** @param {Side} side @param {string} raw @param {import('../canvas/text-edit.js').TextEdit} edit
     * @param {{ goesOn: (to: string) => void, current: (to: string) => HTMLElement | null,
     *   open: (node: HTMLElement) => boolean, notDrawn: (to: string) => void }} how
     * @returns {string | Promise<string>} why not, or '' */
    join(side, raw, edit, { goesOn, current, open, notDrawn }) {
      const now = plan(side, raw);
      if (!now) return NO;
      if (typeof now === 'string') return now;
      const { ops, to, at, front, rest, typed, caret } = now, was = edit.ids;
      const land = () => {
        const node = current(to);
        if (!node) notDrawn(to);
        else if (deepActiveElement(canvas) === node && open(node)) {
          /** @type {HTMLTextAreaElement} */ (deepActiveElement(canvas)).setSelectionRange(at, at);
        }
      };
      if (!ops.length) {
        ctrl.focusBlock(to);
        land();
        return '';
      }
      goesOn(to);
      // What is written before the app has answered stands among the words of both.
      const on = edit.goOn;
      edit.goOn = (more) => on?.(Object.assign(more, { was: front + more.was + rest, text: front + more.text + rest,
        from: more.from + front.length, to: more.to + front.length, cuts: more.cuts.map((cut) => cut + front.length),
        front })) ?? false;
      edit.ids = [to];
      edit.front = front;
      const why = ctrl.applyText(ops, 'Joined texts', /** @type {any} */ ({ after: [to], focus: false, typed, caret,
        report(/** @type {unknown} */ error) { if (!error && !edit.late?.()) land(); } }));
      const over = (/** @type {string} */ no) => {
        if (no) [edit.ids, edit.front] = [was, undefined];
        return no;
      };
      return typeof why === 'string' ? over(why) : why.then(over);
    },
  };
}
