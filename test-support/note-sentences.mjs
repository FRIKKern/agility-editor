// Every sentence the note can say, with the fewer words it has for little room, taken from the code that says it.
// `keeps`: what must be on the screen however little room there is. `lines`: it may take more lines than are free,
// since it asks for something or warns, and has no shorter form.
import { movedShown, otherPage, partPlace, partStuck } from '../src/canvas/article-said.js';
import { stepArticle } from '../src/canvas/article-flow.js';
import { kindIssue, LOAD_ERROR, MOVING_HELD, MOVING_TOO_LARGE, PAGE_FULL, tooManyPixels, unreadable }
  from '../src/chrome/image-file.js';
import { addedSaid } from '../src/chrome/palette-mount.js';
import { deletedSaid } from '../src/element/key-note.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { backspaceHint, editHintShort, editHintText, TAP_SAVES } from '../src/element/edit-hint.js';
import { stepSaid } from '../src/element/history-view.js';
import { stuckSaid } from '../src/element/move-said.js';
import * as jobs from '../src/chrome/picture-jobs.js';
import { landedWords, TOO_SLOW } from '../src/chrome/picture-line.js';
import { NO_DESCRIPTION, OLD_CAPTION, OLD_DESCRIPTION } from '../src/chrome/picture-words.js';
import { WORDS } from '../src/element/picture-drop.js';
import { comingWords, goneWords, hereWords, REFUSED, refusedWords } from '../src/element/picture-new.js';

const NAME = '“Warm water from the harbour and the old engine that…”';
const HEADING = 'Heading ' + NAME, QUOTE = 'Quote ' + NAME;

/** How many places in each file speak in the note. Another one means another sentence here. */
export const PLACES = { 'article-keys.js': 9, 'lift-rules.js': 5, 'choose-blocks.js': 2, 'keyboard.js': 7,
  'move-writes.js': 7, 'canvas-writing.js': 3, 'canvas-input.js': 3, 'edit-hint.js': 2, 'history-view.js': 1,
  'controller.js': 1, 'key-note.js': 1, 'picture-drop.js': 11, 'picture-new.js': 3, 'palette-say.js': 1,
  'bp-agility.js': 1 };

/** @typedef {import('../src/chrome/said-fit.js').Fewer} Fewer
 * @typedef {{ text: string, how?: Fewer, keeps: RegExp, lines?: boolean }} Said */

/** @param {import('../src/model/types.js').Section} page an article @param {boolean} touch @returns {Said[]} */
export function sentences(page, touch) {
  const ids = page.blocks.map(({ id }) => id), last = ids.length - 1;
  /** @type {Said[]} */ const out = [];
  const add = (text, keeps, how = {}, lines = false) => out.push({ text, how, keeps, lines });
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
  // A move that would lay a block over another is not made. That warns, and says all it knows.
  const back = ['', `${HEADING} put back. `, '12 blocks put back. '];
  for (const what of back) for (const n of ['', ' and 12 more blocks']) {
    add(`${what}That would cover ${QUOTE}${n}.`, /That would cover Quote .*\.$/, {}, true);
  }
  for (const step of [-1, 1]) for (const part of [[ids[0]], ids]) add(partStuck(page, part, step, 'wide'), /lready/,
    { short: `Already at the ${step < 0 ? 'top' : 'bottom'}.` });
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) for (const part of [[ids[0]], ids.slice(0, 2)])
    for (const shiftKey of [false, true]) add(stuckSaid(page, part, { key, shiftKey }), /already|can't/, {}, true);
  const stop = 'The selected blocks would cover other words there.';
  add(stop + ' Drop them with Space. Then Alt+Up or Alt+Down moves them past a block.', /cover other words there/,
    { short: 'They would cover other words there.', keys: true });
  add('Alt+Up or Alt+Down moves the selected blocks together.', /^Alt\+Up or Alt\+Down moves/,
    { short: 'Alt+Up or Alt+Down moves them.' });
  add("The selected blocks can't be moved up or down together here.", /can't .*move.* up or down together here/,
    { short: "They can't move up or down together here." });
  add(`${HEADING} can't grow here. It would cover another block.`, /can't grow here\. It would cover/, {}, true);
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
  // On a free grid a move can cover other blocks. That is a warning, and says all it knows.
  add('Row 12, column 12.', /^Row 12, column 12\.$/);
  add('16 columns wide, 12 rows tall.', /^16 columns wide, 12 rows tall\.$/);
  add(`Row 12, column 2. The 3 empty rows above it close. No longer overlaps ${HEADING}.`,
    /^Row 12, column 2\. The 3 empty rows above it close\. No longer overlaps /, {}, true);
  for (const key of ['Undo', 'Escape']) for (const did of [`Dropped ${HEADING}. Row 12, column 2.`,
    'Row 12, column 2.', `Moved ${HEADING}.`]) {
    add(`${did} Covers ${QUOTE} and ${HEADING}. Lies under ${QUOTE}. ${key} takes it back.`,
      /Covers .*\. Lies under .*\. (Undo|Escape) takes it back\.$/, {}, true);
  }
  for (const text of ['Cancelled waiting moves.', 'Cancelled 2 queued Undo and Redo requests.',
    'Save failed. The move has not been undone.', 'Save failed. Cancelled waiting moves.',
    'Finish saving the moves before using Redo.', 'Cannot use Undo while the editor is locked.',
    'Undo 12 after saving.', 'There is no saved move left to undo.', 'Paragraph split.',
    'Added Quote.', backspaceHint('MacIntel'),
    backspaceHint('Win32')]) add(text, new RegExp('^' + text.replace(/[.+]/g, '\\$&') + '$'));
  add('Could not add Quote. The page is too large to save. Take out a picture and try again.',
    /^Could not add Quote\. .*again\.$/, {}, true);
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
  // What becomes of a picture that is read first, and what the panel's closed form says of one.
  const file = 'Warm water from the pier.jpg', kept = { src: 'data:image/jpeg;base64,A', from: 9e6, to: 4e5 };
  for (const words of [unreadable(file), tooManyPixels(file, 12000, 9000), PAGE_FULL, MOVING_TOO_LARGE, MOVING_HELD,
    TOO_SLOW, REFUSED, goneWords(file), refusedWords(file, 'The page is closed for changes.'), jobs.REFUSED,
    jobs.CHANGED, jobs.STOPPED, jobs.FAILED, jobs.SAME, jobs.READY, LOAD_ERROR, NO_DESCRIPTION, OLD_DESCRIPTION,
    OLD_CAPTION, hereWords(file), comingWords([file]), comingWords([file, file]), landedWords(kept),
    landedWords({ ...kept, worse: true }), landedWords({ src: 'data:image/webp;base64,A' })]) {
    add(words, /added|Added|opened|pixels|room|already|eady|loads|loaded|description|caption|on the page|show it|too big|GIF/,
      { short: shortOf(words) });
  }
  for (const side of /** @type {const} */ (['undo', 'redo'])) for (const label of [`Moved ${HEADING}`,
    `Moved ${HEADING} and 12 more blocks`, 'Moved selected blocks', `Edited Paragraph ${NAME}`, 'Reset the page', ''])
    add(stepSaid(side, 'Undo ' + label), /^(Undid|Redid|Undone|Redone)/);
  for (const block of page.blocks) {
    const [words, short] = deletedSaid(block);
    add(words, /^Deleted .+\. Undo takes it back\.$/, { short });
  }
  for (const blockIds of [ids, ids.slice(0, 1)]) add(addedSaid(/** @type {any} */ (
    { label: 'Inserted Hero', blockIds, state: { section: page } })), /^Added Hero[.:]/, {}, true);
  return out;
}

/** A page in article order, for the numbers in the sentences. */
export { otherPage, stepArticle };
