// The sentences of + Block, Publish request, Check page, Reset and a picture that a Reset left behind, in the bar's
// place for words, for the list that is measured in the room there is (note-sentences.mjs). Each has a form that fits
// the line the bar keeps free.
import { NOTHING_TO_CHECK, WAITS } from '../src/chrome/bar.js';
import { addedSaid } from '../src/chrome/palette-mount.js';
import { replacedWords, wordsAfter } from '../src/chrome/picture-page.js';
import { CLEAN, CLEAN_WITH_GAPS, surfacesHeadline, warningsOnWeb } from '../src/chrome/proof-headline.js';
import { CHECK_AGAIN, CHECK_AGAIN_SHORT, LEADS, NUMBER_IN, NUMBER_IN_SHORT } from '../src/chrome/publish-why.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { LOCKED, LOCKED_SHORT, NO_EDIT } from '../src/chrome/save-lock.js';
import { HISTORY_CLEARED, HISTORY_LOST, HISTORY_NOT_KEPT } from '../src/chrome/standalone-history.js';
import { blankSaid, resetSaid, UNDO_WAITS } from '../src/chrome/standalone-reset.js';
import { ON_ITS_WAY } from '../src/chrome/standalone-save-state.js';
import { COMPOSITIONS } from '../src/core/block-template-catalog.js';
import { wordsFor } from '../src/element/check-done.js';
import { editHintShort, editHintText, TAP_SAVES } from '../src/element/edit-hint.js';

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
  for (const name of ['Heading', 'Paragraph']) {
    const paragraph = name === 'Paragraph', prefix = `Added ${name}. `, no = `Could not add ${name}.`;
    add(no + ' The page is locked.', new RegExp(`^Could not add ${name}`), { short: no, beside: true });
    for (const leads of paragraph ? [false] : [false, true]) {
      add(prefix + editHintText(paragraph, 'Win32', paragraph, leads), new RegExp(`^Added ${name}.*save`),
        { short: prefix + (paragraph ? 'Esc saves.' : editHintShort(false, false, false)), keys: true,
          touch: prefix + TAP_SAVES });
    }
  }
  for (const why of [...Object.keys(LEADS), ...Object.values(WAITS), 'Waiting for Check page',
    'The editor is read-only', 'Finish the current edit first', 'Fix the site styles first',
    'Publish requests are unavailable']) {
    add(why.replace(/\.?$/, '.'), new RegExp('^' + why.replaceAll('.', '\\.')));
  }
  add(NUMBER_IN, /^(Your number is in the page now, but not published yet|Number in)\. Run Check page, then p/,
    { short: NUMBER_IN_SHORT });
  // Undo and Redo on a page the host has locked, and Check page after the save it waited for.
  add(NO_EDIT, /^This page can’t be edited now\.$/);
  // The host locks it while the author writes.
  add(LOCKED, /an’t be edited now\. The words are (still )?here\.$/, { short: LOCKED_SHORT });
  add(CHECK_AGAIN[0], /^(The page is saved|Saved)\. Press Check page again\.$/, { short: CHECK_AGAIN_SHORT });
  add(CHECK_AGAIN[1], /^Press Check page again\.$/);
  for (const words of Object.values(ON_ITS_WAY)) add(words, /^(Saving|Resetting|Loading|Undoing the reset)…$/);
  // An error says all it knows, so it isn't here: an edit that isn't saved, or a Reset that was refused
  // (scripts/dev-top-row-why.test.mjs).
  // What Reset says beside Undo reset, and after it. A Reset without an answer has a button, and stands as an error.
  const said = [resetSaid('back to its 12 blocks', 'your 17 blocks'), blankSaid('your edits'),
    blankSaid('the empty page')];
  for (const words of said) {
    add(words, /^The page is (blank|blank again|back to its \d+ blocks)\./, { short: shortOf(words) });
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
