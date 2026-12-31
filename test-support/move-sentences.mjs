// What a key, a lift or the mouse says of a move on the grid, as the code that says it makes it, for the list that is
// measured in the room there is (note-sentences.mjs).
import { wouldCover } from '../src/canvas/covered.js';
import { stepName } from '../src/model/block-said.js';
import { dropWords } from '../src/element/drop-words.js';
import { answeredSaid, landingSaid, moveSaid, moveShort, refusedSaid, unansweredSaid,
} from '../src/element/move-said.js';
import { unsureSaid } from '../src/element/late-answer.js';
import { changedSaid } from '../src/element/reopened-said.js';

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
  // An app doesn't answer in time, and its yes comes after that: the move is on the page or it isn't, a step after it
  // has no answer yet, and it can end a change the author was making.
  const UP = { at: ` above ${heading}`, page: ' on the phone page', name: heading };
  const WIDE = ' on the wide page', ROW_TO = { at: ' to row 12, column 12', page: WIDE };
  const HERE = { here: 'it in row 12, column 12' }, SIZED = { at: ' to 12 columns and 10 rows', page: WIDE };
  const DONE = /(?:was|were) (?:moved|resized|added)|^(?:Moved|Resized|Copied|Copy added|Copies added)/;
  const NOT_SURE = '^(?:Move|Size|Copy) not confirmed\\. Save, then open it again\\.$';
  const UNSURE = new RegExp(`may not be stored\\..* open the page again|${NOT_SURE}`);
  const UNSHOWN = new RegExp(`^(?=.*(?:${DONE.source}))`
    + '.*(?:open the page again|not shown\\. Save, then open it again\\.$)');
  const NEXT = new RegExp(`got no answer.* open the page again|${NOT_SURE}`);
  const ENDED = /was cancelled\. You can make it again\.$|, new change cancelled\. Make it again\.$/;
  for (const [label, ...stored] of /** @type {const} */ ([[`Moved ${heading}`, UP, ROW_TO, HERE],
    [`Moved ${heading} and 12 more blocks`, UP, { ...ROW_TO, at: ', the first to row 12, column 12' }],
    ['Moved selected blocks', UP], [`Resized ${heading}`, SIZED], ['Duplicated a block by dragging', UP],
    ['Duplicated 12 blocks by dragging', UP]])) {
    const [text, short] = unansweredSaid(label);
    add(text, /^No answer came\./, { short, beside: true });
    for (const stopped of [false, true]) {
      const [all, few] = unsureSaid(label, stopped, heading);
      add(all, UNSURE, { short: few, beside: true });
    }
    // The page is opened again meanwhile, and somebody has changed it, or a new block isn't there. A copy is or isn't.
    if (!label.startsWith('Duplicated')) {
      const [all, few] = changedSaid(label, 13);
      add(all, UNSURE, { short: few, beside: true });
      const [gone, brief] = changedSaid(label, 13, true);
      add(gone, UNSURE, { short: brief, beside: true });
    }
    for (const stopped of [false, true]) for (const next of ['', `Moved ${heading}`, `Resized ${heading}`]) {
      const [all, few] = answeredSaid(label, true, stopped, stored[0], next);
      add(all, next ? NEXT : stopped ? ENDED : DONE, { short: few, beside: true });
      for (const at of stored) {
        const [long, brief] = answeredSaid(label, false, stopped, at, next);
        add(long, next ? NEXT : UNSHOWN, { short: brief, beside: true });
      }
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
