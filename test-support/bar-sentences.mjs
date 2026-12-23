// The sentences of + Block, Publish request, Check page, a Reset that failed and a picture that a Reset left behind, in
// the bar's place for words, for the list that is measured in the room there is (note-sentences.mjs). Each has a form
// that fits the line the bar keeps free.
import { NOTHING_TO_CHECK, WAITS } from '../src/chrome/bar.js';
import { addedSaid } from '../src/chrome/palette-mount.js';
import { replacedWords, wordsAfter } from '../src/chrome/picture-page.js';
import { CLEAN, CLEAN_WITH_GAPS, surfacesHeadline, warningsOnWeb } from '../src/chrome/proof-headline.js';
import { LEADS } from '../src/chrome/publish-why.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { HISTORY_CLEARED, HISTORY_LOST, HISTORY_NOT_KEPT } from '../src/chrome/standalone-history.js';
import { resetSaid, UNDO_WAITS } from '../src/chrome/standalone-reset.js';
import { couldNot, ON_ITS_WAY, UNREACHABLE } from '../src/chrome/standalone-save-state.js';
import { COMPOSITIONS } from '../src/core/block-template-catalog.js';
import { wordsFor } from '../src/element/check-done.js';

/** Every kind of result Check page can have, as the bar says it and in little room. */
function results() {
  const list = Array(123).fill(0), kinds = [{ state: 'matches', differences: [] },
    { state: 'differs', differences: list }, { state: 'differs', differences: list, blocked: true },
    { state: '', differences: [] }];
  const heads = [CLEAN, CLEAN_WITH_GAPS, warningsOnWeb(12)].flatMap((web) => [[], list].flatMap((deadLinks) =>
    kinds.flatMap((email) => kinds.map((tui) => surfacesHeadline(web, { email, tui, deadLinks })))));
  return [...heads, 'Blocked', 'Couldn’t check', NOTHING_TO_CHECK].map((how) => wordsFor(how, list.length));
}

/** @param {import('../src/model/types.js').Section} page
 * @param {(text: string, keeps: RegExp, how?: import('../src/chrome/said-fit.js').Fewer) => void} add */
export function barSentences(page, add) {
  const ids = page.blocks.map(({ id }) => id);
  for (const { metadata: { title } } of COMPOSITIONS) for (const blockIds of [ids, ids.slice(0, 1)]) {
    const words = addedSaid(/** @type {any} */ ({ label: 'Inserted ' + title, blockIds, state: { section: page } }));
    add(words, new RegExp(`^Added ${title}[.:]`), { short: shortOf(words) });
  }
  for (const why of [...Object.keys(LEADS), ...Object.values(WAITS), 'Waiting for Check page',
    'The editor is read-only', 'Finish the current edit first', 'Fix the site styles first',
    'Publish requests are unavailable']) {
    add(why.replace(/\.?$/, '.'), new RegExp('^' + why.replaceAll('.', '\\.')));
  }
  for (const words of Object.values(ON_ITS_WAY)) add(words, /^(Saving|Resetting|Loading|Undoing the reset)…$/);
  // An error that stands, such as an edit that isn't saved, has its buttons and says all it knows: it isn't here.
  for (const kind of /** @type {const} */ (['reset', 'restore'])) for (const why of [UNREACHABLE, 'The disk is full.',
    'The editor’s server refused the request.']) {
    const { text, how } = couldNot(kind, why);
    add(text, /^Could not (reset the page|undo the reset)\./, how);
  }
  // What Reset says beside Undo reset, and after it. A Reset without an answer has a button, and stands as an error.
  const said = [resetSaid('back to its 12 blocks', 'your 17 blocks'), resetSaid('blank again', 'your edits'),
    resetSaid('blank again', 'the empty page')];
  for (const words of said) {
    add(words, /^The page is (blank again|back to its \d+ blocks)\./, { short: shortOf(words) });
  }
  for (const words of [UNDO_WAITS, HISTORY_CLEARED, HISTORY_LOST, ...Object.values(HISTORY_NOT_KEPT)]) {
    add(words, /^(The reset is undone|Undone) when the save has ended|^Undo (starts over|can't be kept)/,
      { short: shortOf(words) });
  }
  for (const before of ['', said[0], 'Reset undone: the page has its 17 blocks again.']) {
    for (const name of ['IMG_4032.jpg', 'Warm water from the harbour and the old engine.jpg']) {
      const words = wordsAfter(before, replacedWords(name));
      add(words, /“[^”]*” was not added/, { short: shortOf(words) });
    }
  }
  for (const [text, short] of results()) add(`${text}. The result is at the bottom of the page.`,
    /^(Check page (is done|couldn’t finish)|Checked\.|Nothing to check yet)/, { short });
}
