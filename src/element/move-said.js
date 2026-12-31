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
export function laterParts(label) {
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

/** Where a step leaves its blocks: a step can place one more than once on a page, and the last place stands.
 * @param {any[]} ops @returns {any[]} one for each block and page */
export function lastPlaces(ops) {
  const last = new Map();
  for (const op of ops) if (op.op === 'place' && op.area) last.set(`${op.frame}\0${op.id}`, op);
  return [...last.values()];
}

const PAGE = { wide: ' on the wide page', compact: ' on the phone page' };
/** Where a step put its blocks, as the step itself has it. `here`: where the page still shows them, if it doesn't say.
 * `name`: of the one that was copied. @typedef {{ at?: string, page?: string, here?: string, name?: string }} Stored */

/** On a page stored as an article a block is above or below the nearest one that made room for it, else in a row and a
 * column. A new size is that size. @param {Section | undefined} section the page by now
 * @param {any[]} ops the steps that stand @param {string[]} chosen @param {string} frame the page the author looks at
 * @param {boolean} size @param {FieldTitles} [fields] @returns {Stored} */
export function storedAt(section, ops, chosen, frame, size, fields) {
  if (!section) return {};
  const made = ops.flatMap(({ op, block }) => op === 'insert-after' ? [block] : []);
  const ids = made.length ? made.map(({ id }) => id) : chosen;
  const places = lastPlaces(ops);
  const all = places.filter(({ id }) => ids.includes(id)), of = all.find((op) => op.frame === frame) ?? all[0];
  const name = made.length === 1 ? stepName(made[0], undefined, fields) : '';
  if (!of) {
    const now = made.length ? undefined : resolvePlaces(section, frame)[ids[0]]?.area;
    return { name, here: now && `${ids.length > 1 ? 'the first' : 'it'} in row ${now[0]}, column ${now[1]}` };
  }
  const own = all.filter((op) => op.frame === of.frame).map(({ area }) => area)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const [[top, left, bottom, right]] = own, end = Math.max(...own.map((area) => area[2])), page = PAGE[of.frame] ?? '';
  if (size) return { page, at: ` to ${count(right - left, 'column')} and ${count(bottom - top, 'row')}` };
  const [near] = section.layout.article !== true ? [] : places
    .filter(({ id, frame: on }) => on === of.frame && !ids.includes(id))
    .flatMap(({ id, area: [from, , to] }) => from >= end ? [{ id, side: 'above', far: from - end }]
      : to <= top ? [{ id, side: 'below', far: top - to }] : []).sort((a, b) => a.far - b.far);
  const block = near && section.blocks.find(({ id }) => id === near.id);
  return { name, page, at: block ? ` ${near.side} ${stepName(block, undefined, fields)}`
    : `${own.length > 1 ? ', the first' : ''} ${made.length ? 'in' : 'to'} row ${top}, column ${left}` };
}

const NOUN = { Moved: 'Move', Resized: 'Size', Duplicated: 'Copy' };
/** In few words: what is true of a step, or of the last of two, when nobody knows whether the app has stored it.
 * @param {string} did */
export const unconfirmed = (did) => `${NOUN[did] ?? 'Change'} not confirmed. Save, then open it again.`;

const NEXT = { Moved: 'move', Resized: 'change of size', Duplicated: 'copy' };
/** The app's yes to such a step came after all: what happened, what the page shows, and what the author can do.
 * `shown`: it is in the page now. `stopped`: that ended a move or a new size the author was making. `later`: a step
 * after it, with the same block, that has no answer yet.
 * @param {string} label @param {boolean} [shown] @param {boolean} [stopped] @param {Stored} [stored]
 * @param {string} [later] @returns {[string, string]} */
export function answeredSaid(label, shown, stopped, { at = '', page = '', here = '', name = '' } = {}, later = '') {
  const { did, what, many } = laterParts(label), copy = did === 'Duplicated', then = later && partsOf(later).did;
  const who = !copy ? what[0].toUpperCase() + what.slice(1) : many ? `Copies of ${what}` : `A copy of ${name || what}`;
  const done = `${many ? 'were' : 'was'} ${copy ? 'added' : DO[did] ? did.toLowerCase() : 'changed'}`;
  const few = copy ? 'Copied' : did, it = many ? 'them' : 'it';
  const ended = stopped ? ' The change you were making was cancelled.' : '';
  if (shown && !later) {
    return [`${who} ${done}, and this page shows ${it} now.${ended && `${ended} You can make it again.`}`,
      stopped ? `${few}, new change cancelled. Make it again.`
        : `${copy ? `${many ? 'Copies' : 'Copy'} added` : did}, and shown now.`];
  }
  const next = later && ` The next ${NEXT[then] ?? 'change'} got no answer`;
  const see = !next && at ? '' : copy || [did, then].includes('Resized')
    ? ` to see how ${many ? 'they look' : 'it looks'}` : ` to see where ${many ? 'they are' : 'it is'}`;
  const first = `${who} ${done}${shown ? '' : `${at}${page}, but this page ${
    here ? `still shows ${here}` : `can’t show ${it} yet`}`}.`;
  return [`${first}${next && `${next}, and may be stored too.`}${ended}`
    + ` When your work is saved, open the page again${see}.`,
  later ? unconfirmed(then) : `${few}, not shown. Save, then open it again.`];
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
