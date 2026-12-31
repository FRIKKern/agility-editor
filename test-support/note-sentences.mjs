// Every sentence the note can say, with the fewer words it has for little room, taken from the code that says it.
// `keeps`: what must be on the screen however little room there is. All of them fit in the room the bar keeps free, so
// the page stays still. What canvas-input.js and canvas-writing.js give the canvas alert (`say`) is only read out.
import { movedShown, otherPage, partPlace, partStuck } from '../src/canvas/article-said.js';
import { stepArticle } from '../src/canvas/article-flow.js';
import { kindIssue } from '../src/chrome/image-file.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { toRetry } from '../src/canvas/hands.js';
import { LOCKED, NEVER, NO, NOT_HERE } from '../src/canvas/refused-text.js';
import { backspaceHint, editHintShort, editHintText, NEW_PAGE, TAP_SAVES } from '../src/element/edit-hint.js';
import { stepSaid } from '../src/element/history-view.js';
import { REPLACED, REPLACED_SHORT, UNSEEN, UNSEEN_SHORT } from '../src/element/key-note.js';
import { stuckSaid, stuckShort } from '../src/element/move-said.js';
import { lostSaid, refusedSaid } from '../src/element/not-saved.js';
import { takenFrom, TOLD } from '../src/element/others-words.js';
import { wasNot } from '../src/element/say-letters.js';
import { CLOSED, FILLED, GONE, KEY_WAITS, NOT_NOW, NOT_YET, notWritten, WORDS_WAIT, WRITE_AGAIN, writtenLast,
} from '../src/element/one-click-said.js';
import { WORDS } from '../src/element/picture-drop.js';
import { FILLED_SHORT } from '../src/canvas/bound-note.js';
import { barSentences } from './bar-sentences.mjs';
import { moveSentences } from './move-sentences.mjs';
import { panelSentences } from './panel-sentences.mjs';

const NAME = '“Warm water from the harbour and the old engine that…”';
const HEADING = 'Heading ' + NAME, QUOTE = 'Quote ' + NAME;

/** How many places in each file speak in the note. Another one means another sentence here. */
export const PLACES = { 'article-keys.js': 9, 'lift-rules.js': 5, 'choose-blocks.js': 2, 'keyboard.js': 9,
  'move-writes.js': 8, 'canvas-writing.js': 4, 'canvas-input.js': 7, 'edit-hint.js': 5, 'history-view.js': 4,
  'controller.js': 1, 'key-note.js': 6, 'picture-drop.js': 11, 'picture-new.js': 4, 'palette-say.js': 1,
  'bp-agility.js': 1, 'one-click.js': 1, 'kept-letters.js': 2, 'clicks-left.js': 4, 'others-words.js': 8,
  'say-letters.js': 1, 'not-saved.js': 2, 'host-local.js': 2, 'locked-said.js': 1,
  'late-answer.js': 1 };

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
    add(`Dropping ${what}. The page waits for an answer.`, /^Dropping .*\.$/, { short: `Dropping ${what}.` });
    add(`${what} put back`, /put back$/);
  }
  moveSentences(add);
  for (const text of ['Cancelled waiting moves.', 'Cancelled 2 queued Undo and Redo requests.',
    'Save failed. The move has not been undone.', 'Save failed. Cancelled waiting moves.',
    'Finish saving the moves before using Redo.', 'Cannot use Undo while the editor is locked.',
    'Undo 12 after saving.', 'There is no saved move left to undo.', 'Paragraph split.',
    'Added Quote.', 'Added Two columns.', 'Added Three columns.', backspaceHint('MacIntel'),
    backspaceHint('Win32')]) add(text, new RegExp('^' + text.replace(/[.+]/g, '\\$&') + '$'));
  add('This block has no content editor here.', /no content editor here/);
  add('This paragraph cannot be edited here.', /cannot be edited here/);
  add(REPLACED, /replaced\. Undo (brings them back|restores them)\.$/, { short: REPLACED_SHORT });
  // That the page couldn't be drawn (host-local.js) has its own line, and takes the room it needs.
  add(UNSEEN, /wasn’t deleted|^Not deleted/, { short: UNSEEN_SHORT });
  add('This press deleted nothing. Another block is chosen now. Press Delete again to delete it.',
    /deleted nothing|^Nothing deleted/, { short: 'Nothing deleted. Another block is chosen.' });
  // Delete that the editor itself refuses. Two more of them are in panel-sentences.mjs.
  for (const why of ['Delete works on one block at a time. Select one block to delete it.',
    'Wait for the save to finish before deleting this block.', 'Finish moving this block before deleting it.']) {
    add(why, /to delete it|^Wait for the save|^Finish moving/, { short: shortOf(why), beside: true });
  }
  // One click by mouse, where nobody can write, or while an app decides. The words are as many as were typed meanwhile.
  add('This page can’t be edited now.', /can’t be edited now/);
  add(FILLED_SHORT, /^Filled from a field/);
  for (const [[text, how], keeps] of /** @type {const} */ ([[WRITE_AGAIN, /not written.*again/],
    [KEY_WAITS, /key did nothing/],
    [WORDS_WAIT, /did nothing to the words above|words above are unchanged/]])) add(text, keeps, how);
  for (const why of [NOT_NOW, FILLED, GONE, CLOSED, NOT_YET]) {
    const [text, how] = notWritten('Warm water from the harbour', why);
    add(text, /^Not written: “/, how);
  }
  const [placed, placedHow] = writtenLast('Warm water from the harbour');
  add(placed, /^Written last in its text: “/, placedHow);
  if (!touch) add(NEW_PAGE, /^Enter goes on to the text\.$/); // by touch nothing is said
  // Columns open their first heading, which is one line: how a longer text ends is never said after them.
  const few = ['', 'Added Quote. '], all = [...few, 'Added Two columns. ', 'Added Three columns. '];
  for (const [multiline, paragraph, title] of /** @type {const} */ ([[false, false, false], [true, false, false],
    [true, true, false], [false, false, true]])) for (const quote of multiline ? few : all) {
    add(quote + editHintText(multiline, 'Win32', paragraph, title), touch ? /Tap outside to save\.$/ : /save/,
      { short: quote + editHintShort(multiline, paragraph, !!title && !quote), keys: true, touch: quote + TAP_SAVES });
  }
  // What a picture dropped or pasted gets for an answer. Two of the words only stand beside the pointer.
  const { replace, after, ...answers } = WORDS;
  for (const words of Object.values(answers)) {
    add(words, /added|first|[Ff]illed|address|Drop|Paste/, { short: shortOf(words) });
  }
  for (const [type, name] of [['image/svg+xml', 'map.svg'], ['image/heic', 'Warm water from the pier.heic'],
    ['text/plain', 'Warm water from the pier.txt']]) {
    const words = kindIssue(/** @type {File} */ ({ type, name }));
    add(words, /SVG .*PNG|HEIC photo.*JPEG|” (is not an image .+|can’t be added\.$)/, { short: shortOf(words) });
  }
  for (const side of /** @type {const} */ (['undo', 'redo'])) for (const label of [`Moved ${HEADING}`,
    `Moved ${HEADING} and 12 more blocks`, 'Moved selected blocks', `Edited Paragraph ${NAME}`, 'Reset the page', ''])
    add(stepSaid(side, 'Undo ' + label), /^(Undid|Redid|Undone|Redone)/);
  for (const what of ['“q”', 'That letter']) {
    add(`${what} was not written: no text is open. Choose a text and press Enter to write.`, /was not written/,
      { short: `${what} was not written: no text is open.` });
    const [text, short] = wasNot(what);
    add(text, /was not written/, { short, beside: true });
  }
  // An app says no to a step, in its own words, or a layout rule needs the block.
  for (const no of ['Could not delete this block.', 'Could not add Quote.', 'Could not add Three columns.',
    'Could not follow article order.']) {
    add(`${no} The page is locked.`, new RegExp(`^${no.slice(0, -1)}\\.`), { short: no, beside: true });
  }
  add('This block is used by a layout rule. Remove the rule before deleting the block.',
    /Remove .*rule before deleting/, { short: 'Remove the layout rule before deleting it.', beside: true });
  // And to words, which stay in their box, or go with it. The last is after somebody else has changed the text.
  const screen = /** @type {any} */ ({ defaultView: { matchMedia: () => ({ matches: touch }) } });
  for (const why of [NO, NEVER, LOCKED, NOT_HERE, '']) {
    const how = why && toRetry(screen, 'words', {}, why);
    const [text, short] = refusedSaid('Warm water from the harbour', { why: why || NO, words: true, how });
    add(text, /^“.*” not saved/, { short });
  }
  for (const why of [undefined, CLOSED]) {
    const [lost, fewer] = lostSaid('Warm water from the harbour', why);
    add(lost, /^Not saved: “/, { short: fewer });
  }
  for (const [text, how] of Object.values(TOLD)) add(text, /[Ss]omebody else|their words/, how);
  const [there, fewThere] = takenFrom(HEADING);
  add(there, /[Ss]omebody else/, { short: fewThere, beside: true });
  barSentences(page, add);
  panelSentences(page, add, touch);
  return out;
}

/** A page in article order, for the numbers in the sentences. */
export { otherPage, stepArticle };
