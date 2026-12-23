// What the panel says in the bar's place for words while its form is closed, and what a deletion says, for the list
// that is measured in the room there is (note-sentences.mjs). What stands with a "Go to ..." button beside it is not
// here: the button is higher than the line.
import { NOT_APPLIED } from '../src/chrome/block-inspector-row.js';
import { LOAD_ERROR, MOVING_HELD, MOVING_TOO_LARGE, PAGE_FULL, tooManyPixels, unreadable }
  from '../src/chrome/image-file.js';
import * as jobs from '../src/chrome/picture-said.js';
import { shortOf, withShort } from '../src/chrome/said-fit.js';
import { boundNote } from '../src/canvas/text-edit.js';
import { FILLED_SHORT } from '../src/element/canvas-writing.js';
import { deletedSaid } from '../src/element/key-note.js';
import '../src/chrome/panel-line.js';
import { allComing, goneWords, hereWords, lookWords, readyWords, REFUSED, refusedWords }
  from '../src/element/picture-new-words.js';
import { BOUND_BLOCK, ONLY_BLOCK } from '../src/ops/remove-block.js';

/** @param {import('../src/model/types.js').Section} page
 * @param {(text: string, keeps: RegExp, how?: import('../src/chrome/said-fit.js').Fewer) => void} add */
export function panelSentences(page, add) {
  for (const block of page.blocks) {
    const [words, short] = deletedSaid(block);
    add(words, /^Deleted .+\. Undo takes it back\.$/, { short });
  }
  for (const why of [ONLY_BLOCK, BOUND_BLOCK]) add(why, /deleting it\.$/, { short: shortOf(why) });
  add('The editor is read-only.', /read-only/);
  add(boundNote({ id: 'p', type: 'paragraph', binding: { field: 'openingHours.summer.weekdays' } }), /^Filled from/,
    { short: FILLED_SHORT });
  // Words left with another block (inspector-notice.js), or that wait for a save.
  add(withShort('Your edit to Link target on “Warm water from the harbour” wasn’t applied. Use letters, numbers, - and '
    + '_ only. Select the block to return to it.', 'Your edit to Link target wasn’t applied.'), /wasn’t applied\./,
  { short: 'Your edit to Link target wasn’t applied.' });
  add(NOT_APPLIED, /^Not applied.*once it saves\.$/, { short: shortOf(NOT_APPLIED) });
  const file = 'Warm water from the pier.jpg', kept = { src: 'data:image/jpeg;base64,A', from: 9e6, to: 4e5 };
  for (const words of [unreadable(file), tooManyPixels(file, 12000, 9000), PAGE_FULL, MOVING_TOO_LARGE, MOVING_HELD,
    jobs.TOO_SLOW, jobs.REFUSED, jobs.CHANGED, jobs.STOPPED, jobs.FAILED, jobs.SAME, jobs.READY, LOAD_ERROR,
    jobs.comingWords(file), jobs.landedWords(kept), jobs.landedWords({ ...kept, worse: true }),
    jobs.landedWords({ src: 'data:image/webp;base64,A' }), REFUSED, goneWords(file), hereWords(file),
    lookWords(file, { ...kept, worse: true }), refusedWords(file, 'The page is closed for changes.'),
    refusedWords(file, 'This page is being published by someone else, and is closed until that is done.'),
    allComing([file, file]), readyWords(1), readyWords(2)]) {
    add(words, /[Aa]dded|opened|pixels|room|already|eady|load|show it|too big|GIF|on the page/,
      { short: shortOf(words) });
  }
}
