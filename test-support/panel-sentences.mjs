// What the panel says in the bar's place for words while its form is closed, and what a deletion says, for the list
// that is measured in the room there is (note-sentences.mjs). What stands with a "Go to ..." button beside it is not
// here: the button is higher than the line.
import { LOAD_ERROR, MOVING_HELD, MOVING_TOO_LARGE, PAGE_FULL, tooManyPixels, unreadable }
  from '../src/chrome/image-file.js';
import * as jobs from '../src/chrome/picture-said.js';
import { REPLACED } from '../src/chrome/form-said.js';
import { shortOf, withShort } from '../src/chrome/said-fit.js';
import { boundNote, FILLED_SHORT } from '../src/canvas/bound-note.js';
import { deletedSaid } from '../src/element/key-note.js';
import '../src/chrome/panel-line.js';
import { formGone, goneNotice, numbersGone, numbersNotice, REFUSED, waitsNotice }
  from '../src/chrome/inspector-notice.js';
import { BOUND_BLOCK, ONLY_BLOCK } from '../src/ops/remove-block.js';

/** @param {import('../src/model/types.js').Section} page
 * @param {(text: string, keeps: RegExp, how?: import('../src/chrome/said-fit.js').Fewer) => void} add
 * @param {boolean} touch */
export function panelSentences(page, add, touch) {
  for (const block of page.blocks) {
    const [words, short] = deletedSaid(block);
    add(words, /^Deleted .+\. Undo takes it back\.$/, { short });
  }
  for (const why of [ONLY_BLOCK, BOUND_BLOCK]) add(why, /deleting it\.$/, { short: shortOf(why) });
  add('The editor is read-only.', /read-only/);
  for (const words of [REPLACED, shortOf(REPLACED)])
    add(words, /replaced a change.*Undo brings/, { short: shortOf(words) });
  add(boundNote({ id: 'p', type: 'paragraph', binding: { field: 'openingHours.summer.weekdays' } }), /^Filled from/,
    { short: FILLED_SHORT });
  // Words left with another block (inspector-notice.js).
  add(withShort('Your edit to Link target on “Warm water from the harbour” wasn’t applied. Use letters, numbers, - and '
    + '_ only. Select the block to return to it.', 'Your edit to Link target wasn’t applied.'), /wasn’t applied\./,
  { short: 'Your edit to Link target wasn’t applied.' });
  // Undo and words in the fields beside the canvas.
  const name = 'Warm water from the harbour', reason = 'Use letters, numbers, - and _ only.';
  const left = { label: 'Link target', name, reason, composing: false }, typed = 'Column span 9';
  const outs = ['Correct it, or empty the field and press Escape.', 'Correct it, or write “opening-hours” again.',
    'Write what stood there to give it up.', 'Write the question, or empty its example.'];
  for (const [words, keeps] of /** @type {[string, RegExp][]} */ ([
    ...(/** @type {const} */ (['undo', 'redo'])).flatMap((side) => [
      ...[undefined, ...outs].map((out) => /** @type {[string, RegExp]} */ (
        [waitsNotice(side, { ...left, out }, touch), /^.{4} waits[.:] .*isn’t applied\./])),
      [waitsNotice(side, { ...left, composing: true }, touch), /^.{4} waits\. Finish the letter/],
      [goneNotice(side, name, ['the pier']), /: the pier$/], [goneNotice(side, name, []), / edit .*is gone\.$/]]),
    [goneNotice(undefined, name, ['the pier']), / was deleted.*: the pier$/],
    [formGone('the pier', true), / was deleted.*: the pier\.$/],
    [formGone('the pier', false), / was changed.*: the pier\.$/],
    [formGone('the pier'), /^You pressed Cancel.*: the pier\.$/],
    [formGone(''), /^You pressed Cancel.* edit .*is gone\.$/],
    [formGone('', true), / was deleted.* edit .*is gone\.$/],
    [goneNotice('change', name, ['the pier']), / changed.*: the pier$/],
    [goneNotice('change', name, []), / changed.* edit .*is gone\.$/],
    [numbersNotice(name, typed, 'Enter a whole number.'), /^Not applied.*: Column span 9\./],
    // An app's no to a button under Layout (place-later.js).
    ...['Pin frame', 'Reset to derived layout'].flatMap((button) => ['Wide', 'Compact'].map((size) =>
      /** @type {[string, RegExp]} */ (
        [numbersNotice(size, button, REFUSED), new RegExp(`^Not applied.*: ${button}\\.`)]))),
    [numbersGone(`“${name}” was deleted`, typed), /umbers .*gone: Column span 9\.$/]])) {
    add(words, keeps, { short: shortOf(words) });
  }
  const file = 'Warm water from the pier.jpg', kept = { src: 'data:image/jpeg;base64,A', from: 9e6, to: 4e5 };
  for (const words of [unreadable(file), tooManyPixels(file, 12000, 9000), PAGE_FULL, MOVING_TOO_LARGE, MOVING_HELD,
    jobs.TOO_SLOW, jobs.REFUSED, jobs.NEVER, jobs.SAID_NO, jobs.CHANGED, jobs.STOPPED, jobs.FAILED, jobs.SAME,
    jobs.READY, LOAD_ERROR, jobs.comingWords(file), jobs.undoneWords(file), jobs.landedWords(kept),
    jobs.landedWords({ ...kept, worse: true }), jobs.landedWords({ src: 'data:image/webp;base64,A' })]) {
    add(words, /[Aa]dded|opened|pixels|room|already|eady|load|show it|too big|GIF/, { short: shortOf(words) });
  }
}
