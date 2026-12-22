// Every sentence the note can say, with the fewer words it has for little room, taken from the code that says it.
// `keeps`: what must be on the screen however little room there is. All of them fit in the room the bar keeps free, so
// the page stays still. Those that canvas-input.js and canvas-writing.js say are only read out.
import { movedShown, otherPage, partPlace, partStuck } from '../src/canvas/article-said.js';
import { stepArticle } from '../src/canvas/article-flow.js';
import { kindIssue } from '../src/chrome/image-file.js';
import { addedSaid, addedShort } from '../src/chrome/palette-mount.js';
import { LEADS } from '../src/chrome/publish-why.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { wordsFor } from '../src/element/check-done.js';
import { backspaceHint, editHintShort, editHintText, TAP_SAVES } from '../src/element/edit-hint.js';
import { stepSaid } from '../src/element/history-view.js';
import { stuckSaid, stuckShort } from '../src/element/move-said.js';
import { WORDS } from '../src/element/picture-drop.js';

const NAME = '“Warm water from the harbour and the old engine that…”';
const HEADING = 'Heading ' + NAME, QUOTE = 'Quote ' + NAME;

/** How many places in each file speak in the note. Another one means another sentence here. */
export const PLACES = { 'article-keys.js': 9, 'lift-rules.js': 5, 'choose-blocks.js': 2, 'keyboard.js': 6,
  'move-writes.js': 7, 'canvas-writing.js': 3, 'canvas-input.js': 3, 'edit-hint.js': 2, 'history-view.js': 1,
  'controller.js': 1, 'picture-drop.js': 12, 'palette-say.js': 1, 'bp-agility.js': 1 };

/** @typedef {import('../src/chrome/said-fit.js').Fewer} Fewer
 * @typedef {{ text: string, how?: Fewer, keeps: RegExp }} Said */

/** @param {import('../src/model/types.js').Section} page an article @param {boolean} touch @returns {Said[]} */
export function sentences(page, touch) {
  const ids = page.blocks.map(({ id }) => id), last = ids.length - 1;
  /** @type {Said[]} */ const out = [];
  const add = (text, keeps, how = {}) => out.push({ text, how, keeps });
  const parts = [[ids[1]], ids.slice(1, 3), [ids[0], ids[2], ids[last]]];
  for (const part of parts) for (const other of ['phone', 'wide']) for (const alone of [true, false]) {
    const page2 = ` The ${other} page ${alone ? 'stays as it was' : 'follows'}.`;
    const label = `Moved ${HEADING}${part.length > 1 ? ` and ${part.length - 1} more blocks` : ''}`;
    const end = alone ? `(, not on the ${other} page\\.|\\.${page2})$` : `\\.(${page2})?$`;
    add(`${label}. ${partPlace(page, part)}${page2}`, new RegExp(`^Moved .*\\d of ${ids.length}${end}`),
      movedShown(page, part, page2));
  }
  // Out of a row of columns, to a line of its own.
  for (const left of [-1, 1]) for (const other of ['phone page follows', 'wide page stays as it was']) {
    const page2 = ` The ${other}.`, end = left < 0 ? 'above it' : 'below it';
    const alone = other.startsWith('wide') ? '(, not on the wide page\\.| as it was\\.)$' : '\\.$';
    add(`Moved ${HEADING} out of the row, to a line of its own ${end}.${page2}`,
      new RegExp(`^Moved .*out of the row.*${alone}`), movedShown(page, [ids[1]], page2, 'wide', left));
  }
  // A move that would lay a block over another is not made.
  const back = ['', `${HEADING} put back. `, '12 blocks put back. '];
  for (const what of back) for (const [n, few] of [['', 'Quote'], [' and 12 more blocks', '13 blocks']]) {
    add(`${what}That would cover ${QUOTE}${n}.`, /That would cover .*\.$/, { short: `That would cover ${few}.` });
  }
  for (const step of [-1, 1]) for (const part of [[ids[0]], ids]) add(partStuck(page, part, step, 'wide'), /lready/,
    { short: `Already at the ${step < 0 ? 'top' : 'bottom'}.` });
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) for (const part of [[ids[0]], ids.slice(0, 2)])
    for (const shiftKey of [false, true]) {
      add(stuckSaid(page, part, { key, shiftKey }), /lready|an't/, stuckShort(part, { key, shiftKey }));
    }
  const stop = 'The selected blocks would cover other words there.';
  add(stop + ' Drop them with Space. Then Alt+Up or Alt+Down moves them past a block.', /cover other words there/,
    { short: 'They would cover other words there.', keys: true });
  add('Alt+Up or Alt+Down moves the selected blocks together.', /^Alt\+Up or Alt\+Down moves/,
    { short: 'Alt+Up or Alt+Down moves them.' });
  add("The selected blocks can't be moved up or down together here.", /can't .*move.* up or down together here/,
    { short: "They can't move up or down together here." });
  add(`${HEADING} can't grow here. It would cover another block.`, /an't grow here\./, { short: "Can't grow here." });
  add('The selection or layout changed. Cancelled the waiting move.', /Cancelled the waiting move/,
    { short: 'Cancelled the waiting move.' });
  add('Wait for Undo or Redo to finish.', /^Wait for Undo or Redo to finish\.$/);
  add('Wait for saving to finish before moving these blocks.', /^Wait for saving to finish/,
    { short: 'Wait for saving to finish.' });
  add('12 blocks selected. Alt+Up or Alt+Down moves them together.', /^12 blocks selected\./,
    { short: '12 blocks selected.', keys: true });
  add('1 block selected.', /^1 block selected\.$/);
  add(`Only ${HEADING} is selected now.`, /^Only .* is selected now\.$/);
  add('The first block is already selected.', /already selected/);
  for (const what of [HEADING, '12 blocks']) {
    add(`Lifted ${what}. Arrows move, Space drops, Escape puts back`, /^Lifted .*\./,
      { short: `Lifted ${what}.`, keys: true });
    add(`Dropped ${what}`, /^Dropped/);
    add(`${what} put back`, /put back$/);
  }
  // On a free grid a move can cover other blocks.
  add('Row 12, column 12.', /^Row 12, column 12\.$/);
  add('16 columns wide, 12 rows tall.', /^16 columns wide, 12 rows tall\.$/);
  add(`Row 12, column 2. The 3 empty rows above it close. No longer overlaps ${HEADING}.`, /No longer overlaps .*\.$/,
    { short: 'No longer overlaps Heading.' });
  for (const key of ['Undo', 'Escape']) for (const did of [`Dropped ${HEADING}. Row 12, column 2.`,
    'Row 12, column 2.', '16 columns wide, 12 rows tall.']) {
    add(`${did} Covers ${QUOTE}. ${key} takes it back.`, /Covers .*\. (Undo|Escape) takes it back\.$/,
      { short: `Covers Quote. ${key} takes it back.` });
    add(`${did} Covers ${QUOTE} and ${HEADING}. Lies under ${QUOTE}. ${key} takes it back.`,
      /(Lies under|Overlaps) .*\. (Undo|Escape) takes it back\.$/,
      { short: `Overlaps 3 blocks. ${key} takes it back.` });
  }
  // After a drop only the overlap is shown, and in little room without names: it never takes a line more.
  for (const [over, short] of [[`Covers ${QUOTE}.`, 'Covers Quote.'], [`Lies under ${QUOTE}.`, 'Lies under Quote.'],
    [`Covers ${QUOTE} and ${HEADING}.`, 'Covers 2 blocks.'], [`Covers ${QUOTE}. Lies under ${HEADING}.`,
      'Overlaps 2 blocks.']]) for (const did of [`Moved ${HEADING}.`, 'Duplicated a block by dragging.']) {
    const undo = 'Undo takes it back.';
    add(`${did} ${over} ${undo}`, /(Covers|Lies under|Overlaps) .*\. Undo takes it back\.$/,
      { shown: `${over} ${undo}`, short: `${short} ${undo}` });
  }
  add(`Moved ${HEADING}. No longer overlaps ${QUOTE}.`, /No longer overlaps .*\.$/,
    { shown: `No longer overlaps ${QUOTE}.`, short: 'No longer overlaps Quote.' });
  for (const text of ['Cancelled waiting moves.', 'Cancelled 2 queued Undo and Redo requests.',
    'Save failed. The move has not been undone.', 'Save failed. Cancelled waiting moves.',
    'Finish saving the moves before using Redo.', 'Cannot use Undo while the editor is locked.',
    'Undo 12 after saving.', 'There is no saved move left to undo.', 'Paragraph split.',
    'Added Quote.', backspaceHint('MacIntel'),
    backspaceHint('Win32')]) add(text, new RegExp('^' + text.replace(/[.+]/g, '\\$&') + '$'));
  add('This block has no content editor here.', /no content editor here/);
  add('This paragraph cannot be edited here.', /cannot be edited here/);
  for (const [multiline, paragraph, title] of /** @type {const} */ ([[false, false, false], [true, false, false],
    [true, true, false], [false, false, true], [false, false, 'heading']])) for (const quote of ['', 'Added Quote. ']) {
    add(quote + editHintText(multiline, 'Win32', paragraph, title), touch ? /Tap outside to save\.$/ : /save/,
      { short: quote + editHintShort(multiline, paragraph, !!title), keys: true, touch: quote + TAP_SAVES });
  }
  add('Enter saves. Esc cancels.', touch ? /^Tap outside to save\.$/ : /^Enter saves\. Esc cancels\.$/,
    { keys: true, touch: TAP_SAVES });
  // What a picture dropped or pasted gets for an answer. Two of the words only stand beside the pointer.
  const { replace, after, ...answers } = WORDS;
  for (const words of Object.values(answers)) {
    add(words, /added|first|[Ff]illed|address|Drop|Paste/, { short: shortOf(words) });
  }
  for (const [type, name] of [['image/svg+xml', 'map.svg'], ['image/heic', 'Warm water from the pier.heic'],
    ['text/plain', 'Warm water from the pier.txt']]) {
    const words = kindIssue(/** @type {File} */ ({ type, name }));
    add(words, /SVG .*PNG|HEIC photo.*JPEG|not an image/, { short: shortOf(words) });
  }
  for (const side of /** @type {const} */ (['undo', 'redo'])) for (const label of [`Moved ${HEADING}`,
    `Moved ${HEADING} and 12 more blocks`, 'Moved selected blocks', `Edited Paragraph ${NAME}`, 'Reset the page', ''])
    add(stepSaid(side, 'Undo ' + label), /^(Undid|Redid|Undone|Redone)/);
  for (const blockIds of [ids, ids.slice(0, 1)]) {
    const hero = /** @type {any} */ ({ label: 'Inserted Hero', blockIds, state: { section: page } });
    add(addedSaid(hero), /^Added Hero[.:]/, { short: addedShort(hero) });
  }
  // Why Publish request waits, and what Check page found, stand in the same place (publish-why.js, check-done.js).
  for (const why of Object.keys(LEADS)) add(why.replace(/\.?$/, '.'), /./);
  for (const [how, fixes] of /** @type {[string, number][]} */ ([
    ['Couldn’t check', 0], ['Blocked', 1], ['Blocked', 12],
    ['Clean on Web, Email and Terminal', 0], ['Clean on Web and Email · Terminal: 12 differences from Web', 0],
    ['Clean on Web, with gaps · Email: 12 differences from Web · Terminal: 12', 0],
    ['12 problems on Web · Email and Terminal not checked', 0], ['Clean on Web · Email and Terminal not checked', 0],
  ])) {
    const [text, short] = wordsFor(how, fixes);
    add(`${text}. The result is at the bottom of the page.`, /^Check(ed\.| page )/, { short });
  }
  return out;
}

/** A page in article order, for the numbers in the sentences. */
export { otherPage, stepArticle };
