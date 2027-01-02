// What a key, a lift or the mouse says of a move on the grid, as the code that says it makes it, for the list that is
// measured in the room there is (note-sentences.mjs).
import { wouldCover } from '../src/canvas/covered.js';
import { LOCKED, NO } from '../src/canvas/refused-text.js';
import { stepName } from '../src/model/block-said.js';
import { LEFT_OUT, notChanged, NOTHING, STAYS } from '../src/element/across-keys.js';
import { dropWords } from '../src/element/drop-words.js';
import { notDone, WHY } from '../src/element/join-plan.js';
import { landingSaid, moveSaid, moveShort, refusedSaid } from '../src/element/move-said.js';
import { BUSY } from '../src/element/others-words.js';

const WORDS = 'Warm water from the harbour and the old engine that drove the pump until last winter';
// `m` is the one that moves. It is drawn over the blocks before it, and under those after it.
const BLOCKS = [...Array(13).keys()].map((i) => ({ id: `q${i}`, type: 'quote', text: `${i + 10} ${WORDS}` }))
  .concat(/** @type {any} */ ([{ id: 'm', type: 'heading', level: 2, heading: WORDS },
    { id: 'n', type: 'paragraph', text: WORDS }]));

/** A page where `places` stand, and all the others far below. @param {Record<string, number[]>} places */
function page(places, article = false) {
  const all = BLOCKS.map(({ id }, i) => [id, { area: places[id] ?? [60 + i, 1, 61 + i, 9] }]);
  return /** @type {any} */ ({ type: 'section', id: 's', blocks: BLOCKS, layout: { mode: 'place', relations: [],
    ...(article && { article }), grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: Object.fromEntries(all) } } } });
}

/** @param {(text: string, keeps: RegExp, how?: import('../src/chrome/said-fit.js').Fewer) => void} add */
export function moveSentences(add) {
  // Two texts that aren't joined, and lines that aren't pasted.
  for (const why of [...Object.keys(WHY), NO, LOCKED]) for (const side of /** @type {const} */ (['above', 'below',
    'pasted'])) {
    const [text, short] = notDone(why, side, 'Warm water\nfrom the harbour');
    add(text, /^Not (joined|pasted): .+\.$/, { short, beside: true });
  }
  // Words marked over several texts.
  for (const [[text, how], keeps] of /** @type {const} */ ([[NOTHING, /^Nothing was changed\..* Esc to write/],
    [LEFT_OUT.picture, /^Only the words were copied/], [LEFT_OUT.text, /^Copied, .*without .*isn’t saved/]])) {
    add(text, keeps, how);
  }
  for (const why of [...Object.keys(STAYS), NO, LOCKED, BUSY]) {
    const [whole, short] = notChanged(why), [text] = notChanged(why, 'Warm water from the harbour');
    add(whole, /^Nothing was changed: .+\.$/, { short, beside: true });
    // Why always stands whole. Long letters give way, as names do, and are left out where there is little room.
    const [all, few] = [whole, short].map((words) => words.replaceAll('.', '\\.'));
    add(text, new RegExp(`^(Not written: “Warm( water from the harbour|( \\w+)*…)”\\. ${all}|${few})$`),
      { short, beside: true });
  }
  const heading = stepName(/** @type {any} */ (BLOCKS.find(({ id }) => id === 'm')));
  const AT = [12, 12, 13, 24], clear = page({ m: [22, 12, 23, 24] }), alone = page({ m: AT });
  const covers = page({ m: AT, q0: AT }), under = page({ m: AT, n: AT });
  const more = page({ m: AT, q0: AT, q1: AT }), both = page({ m: AT, q0: AT, q1: AT, n: AT });
  const OVER = /(Covers|Lies under|Overlaps) .*\. (Undo|Escape) takes it back\.$/, OFF = /No longer overlaps .*\.$/;
  const ROW = /Row 12, column 12\./, SIZE = /12 columns wide, 1 row tall\./;
  for (const [now, before, open, keeps] of /** @type {[any, any, any, RegExp][]} */ ([[alone, clear, alone, ROW],
    [alone, clear, clear, ROW], [alone, covers, clear, OFF], [alone, more, clear, OFF],
    ...[covers, under, more, both].flatMap((now) => [[now, clear, now, OVER], [now, clear, clear, OVER]])])) {
    // By a key, while it is lifted, by a key that changes its size, and dropped with Space.
    for (const lifted of [false, true]) {
      add(moveSaid(now, 'wide', ['m'], false, [], before, open, lifted), keeps,
        moveShort(now, 'wide', ['m'], [], before, lifted, open));
      add(moveSaid(now, 'wide', ['m'], true, [], before, open, lifted), keeps === ROW ? SIZE : keeps,
        moveShort(now, 'wide', ['m'], [], before, lifted));
    }
    const landing = landingSaid(now, 'wide', 'm', open, before);
    add(`Dropped ${heading}${landing && `. ${landing}`}`, landing ? keeps : /^Dropped /,
      moveShort(now, 'wide', ['m'], [], before, false, open));
    // By the mouse, and as a copy.
    for (const label of [`Moved ${heading}`, 'Duplicated a block by dragging']) {
      const said = dropWords(before, now, 'wide', ['m'], [{ op: 'place', id: 'm' }], label, {});
      if (said) add(said.text, keeps, said.how);
    }
  }
  // An app says no to a drag, a new size or a drop, in its own words, also while moves and Undo wait.
  for (const label of [`Moved ${heading}`, `Moved ${heading} by keyboard`, `Moved ${heading} and 12 more blocks`,
    'Moved selected blocks', `Resized ${heading}`, 'Duplicated a block by dragging']) {
    const [no, short] = refusedSaid(label);
    for (const more of ['', 'Cancelled waiting moves. ', 'Cancelled 2 queued Undo and Redo requests. ']) {
      add(`${no} ${more}The page is locked.`, /^Could not (move|resize|duplicate) .*\./, { short, beside: true });
    }
  }
  // On an article a move that would lay a block over another is not made.
  for (const count of [1, 13]) {
    const stands = Object.fromEntries(BLOCKS.slice(0, count).map(({ id }) => [id, AT]));
    const refused = wouldCover(page({ ...stands, m: [22, 12, 23, 24] }, true),
      [{ op: 'place', section: 's', frame: 'wide', id: 'm', area: AT }], 'wide', ['m']);
    for (const back of ['', `${heading} put back. `, '12 blocks put back. ']) {
      add(back + refused?.text, /That would cover .*\.$/, refused?.how);
    }
  }
}
