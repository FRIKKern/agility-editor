// What a keyboard move or resize says once the canvas shows it: where one moved block now starts, or its size after a
// resize, and an overlap as it begins or ends. Mouse drag lets blocks overlap too, so the move stands and the words
// say so at once, in Check page's terms, instead of waiting for Check page to find it. The overlap is said once, on
// the key that first lands the block on others, and once more on the key that leaves it clear: a move over a run of
// blocks names the first it lands on and the last it leaves, not each one in between. A move closes the rows it
// leaves empty, as a drag does (PR 433), so the words say where the block is once they close. They stay open when
// closing them would only move blocks the key did not choose (closeGestureRows), and the words then name the row the
// key put it in. A key that cannot move or resize the block says why, so the press is never silent: Alt+Down on the
// bottom block, whose row closes back under it, says it is already at the bottom.
import { resolvePlaces } from '../canvas/grid.js';
import { landedSaid, landingSaid, overlapSaid } from '../canvas/landed-said.js';
import { stepName } from '../model/block-said.js';

export { landedSaid, landingSaid };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

/** @type {Record<string, string>} */ const DO = { Moved: 'move', Resized: 'resize', Duplicated: 'duplicate' };

/** What a step did, and to what. @param {string} label */
function partsOf(label) {
  const [did, ...rest] = label.split(' ');
  return { did, what: rest.join(' ').replace(/ by (?:keyboard|dragging)$/, '') };
}

/** An app said no to a step, of which `label` says what it would have done: all the words, and few. The app's own
 * reason comes after them. @param {string} label @returns {[string, string]} */
export function refusedSaid(label) {
  const { did, what } = partsOf(label), no = `Could not ${DO[did] ?? 'change'} `, many = /more blocks?$/.test(what);
  return [`${no}${what}.`, `${no}${many ? 'the blocks' : what.replace(/ “.*$/s, '')}.`];
}

/** The same for one that is told of long after it was made. Others can be selected by then.
 * @param {string} label */
function laterParts(label) {
  const { did, what } = partsOf(label), many = /more block$|(?:more|selected|\d) blocks$/.test(what);
  return { did, many, what: what === 'selected blocks' ? 'the blocks' : what };
}

/** An app didn't answer a step in time, so the page is shown without it. Whether the app has it isn't known.
 * @param {string} label @returns {[string, string]} */
export function unansweredSaid(label) {
  const { did, what, many } = laterParts(label), no = 'No answer came.';
  if (did === 'Resized') return [`${no} ${what} is shown in its old size.`, `${no} The old size is back.`];
  if (did === 'Duplicated') return [`${no} The copy of ${what} isn’t shown.`, `${no} The copy isn’t shown.`];
  const name = what[0].toUpperCase() + what.slice(1);
  return many ? [`${no} ${name} are shown where they were.`, `${no} The blocks are back.`]
    : [`${no} ${what} is shown where it was.`, `${no} The block is back.`];
}

/** The app's yes to such a step came after all. `shown`: it is in the page now. `stopped`: that ended a move the
 * author was making. @param {string} label @param {boolean} [shown] @param {boolean} [stopped]
 * @returns {[string, string]} */
export function answeredSaid(label, shown, stopped) {
  const { did, what, many } = laterParts(label);
  const done = `${many ? 'are' : 'is'} ${DO[did] ? did.toLowerCase() : 'changed'}`;
  const more = stopped ? ' The move you were making is cancelled.' : '';
  return shown ? [`The answer came late: ${what} ${done} now.${more}`, `The answer came late. ${did} now.${more}`]
    : [`The answer came late: ${what} ${done}, but this page can’t show it now.${more} When your work is saved, open `
      + 'the page again.', `${did}, but not shown.${more} Save, then open the page again.`];
}

/** Whether that is what `text` says, and not what an app said no to otherwise. @param {string} text */
export const saysRefused = (text) => /^(?:Could not (?:move|resize|duplicate|change) |No answer came\. )/.test(text);

const count = (/** @type {number} */ n, /** @type {string} */ unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;

const ESCAPE = 'Escape takes it back.';
const MOVE = { ArrowLeft: 'at the left edge', ArrowRight: 'at the right edge', ArrowUp: 'in row 1',
  ArrowDown: 'at the bottom' };
const SIZE = { ArrowLeft: '1 column wide', ArrowUp: '1 row tall', ArrowRight: 'as wide as it can go' };

/** Why a move or resize key changed nothing. @param {Section} section @param {string[]} ids
 * @param {{ key: string, shiftKey?: boolean }} ev @param {FieldTitles} [fields] @returns {string} */
export function stuckSaid(section, ids, ev, fields) {
  const group = ids.length > 1, resize = !!ev.shiftKey && !group;
  const block = section.blocks.find(({ id }) => id === ids[0]);
  const who = group ? 'The selected blocks' : stepName(block, undefined, fields);
  const why = /** @type {Record<string, string>} */ (resize ? SIZE : MOVE)[ev.key];
  return why ? `${who} ${group ? 'are' : 'is'} already ${why}.` : `${who} can't ${resize ? 'grow' : 'move'} that way.`;
}

/** What stands for `stuckSaid` in little room: the page shows which block it is.
 * @param {string[]} ids @param {{ key: string, shiftKey?: boolean }} ev */
export function stuckShort(ids, ev) {
  const resize = !!ev.shiftKey && ids.length < 2;
  const why = /** @type {Record<string, string>} */ (resize ? SIZE : MOVE)[ev.key];
  return { short: why ? `Already ${why}.` : `Can't ${resize ? 'grow' : 'move'} that way.` };
}

/** Whether `next` places every block in `frame` where `section` does: a move whose rows closed back under it.
 * @param {Section} section @param {Section} next @param {string} frame */
export const unmoved = (section, next, frame) => {
  const was = resolvePlaces(section, frame), now = resolvePlaces(next, frame);
  return Object.keys(now).every((id) => `${now[id].area}` === `${was[id]?.area}`);
};

/** @param {Section} section the section after the key @param {string} frame @param {string[]} ids the moved blocks
 * @param {boolean} resize @param {FieldTitles} [fields] @param {Section} [before] the section before the key; without
 * it, every overlap is new @param {Section} [open] the section after the key, before its empty rows closed
 * @param {boolean} [lifted] it is not dropped yet, so Escape takes it back and not Undo
 * @returns {string} */
export function moveSaid(section, frame, ids, resize, fields, before, open, lifted = false) {
  const area = resolvePlaces(section, frame)[ids[0]]?.area;
  if (!area) return '';
  const [r0, c0, r1, c1] = area;
  const where = ids.length > 1 ? ''
    : resize ? `${count(c1 - c0, 'column')} wide, ${count(r1 - r0, 'row')} tall.`
      : (open && landedSaid(section, frame, ids[0], open)) || `Row ${r0}, column ${c0}.`;
  return [where, overlapSaid(section, frame, ids, before, fields, false, false,
    lifted ? ESCAPE : undefined)].filter(Boolean).join(' ');
}

/** What stands for `moveSaid`, or a drop's words, where there is little room: an overlap alone, without names, or where
 * the block is without the rows that closed. Undefined for words that are few already.
 * @param {Section} section @param {string} frame @param {string[]} ids @param {FieldTitles} [fields]
 * @param {Section} [before] @param {boolean} [lifted] @param {Section} [open] as in moveSaid; none for a resize
 * @returns {{ short: string } | undefined} */
export function moveShort(section, frame, ids, fields, before, lifted = false, open = undefined) {
  const over = overlapSaid(section, frame, ids, before, fields, 'count', false, lifted ? ESCAPE : undefined);
  if (over) return { short: over };
  if (!open || ids.length > 1 || !landedSaid(section, frame, ids[0], open)) return undefined;
  const [row, column] = resolvePlaces(section, frame)[ids[0]].area;
  return { short: `Row ${row}, column ${column}.` };
}

// A pointer wait owns the note only until the next words or choice.
export const pointerWaits = new WeakMap();

/** @param {import('./host-local.js').SayNote} say @param {string} text
 * @param {string} [more] where it lands @param {{ short: string }} [how] @param {HTMLElement} [editor] */
export function dropSaid(say, text, more = '', how, editor) {
  const short = `${text.replace('Dropped', 'Dropping')}.`, asks = `${short} The page waits for an answer.`;
  let late = false, done = false;
  const current = () => !editor || pointerWaits.get(editor) === pending;
  const pending = () => !done && current();
  if (editor) pointerWaits.set(editor, pending);
  /** @type {ReturnType<typeof setTimeout>} */ let timer;
  function show() {
    if (!pending()) return;
    late = true;
    say?.(asks, { short, quiet: true, pending });
  }
  return {
    asked(hand = false) {
      if (done) return;
      // Even an immediate answer under 0.2 goes through promises. Give it this turn before showing a pointer wait.
      if (hand) setTimeout(show, 0); else show();
      timer = setTimeout(() => { if (pending()) say?.(asks, { short, over: asks, pending }); }, 100);
    },
    stop() { done = true; clearTimeout(timer); },
    /** @param {boolean} taken @param {boolean} [here] whether the layout it was dropped in is still shown */
    ended(taken, here) {
      done = true;
      clearTimeout(timer);
      if (!current()) return;
      if (editor) pointerWaits.delete(editor);
      if (taken || late) say?.(!taken ? '' : more && here ? `${text}. ${more}` : text,
        late ? { ...(here && how), over: asks } : how);
    },
  };
}
