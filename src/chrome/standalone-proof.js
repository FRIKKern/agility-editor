import { blockedSummary, proofIssueList } from '../core/proof-issues.js';
import { starterNotes } from '../core/starter-words.js';
import { EMPTY_PAGE } from '../canvas/empty-page.js';
import { readerState } from '../model/bound-display.js';
import { typeName } from '../model/block-type-name.js';
import { NOTHING_TO_CHECK } from './bar.js';
import { asShown } from './filled-block.js';
import {
  blockedLayoutLine, cleanHeadline, goneFields, layoutLine, publishNote, SURFACES_EVENT, surfacesHeadline, webProblems,
  warningRows,
} from './proof-headline.js';
import { placePublish } from './publish-place.js';
import { backToProof, createShowButton } from './show-label.js';
import { directBlocks } from './surface-parity-checks.js';
import { followProof } from './web-summary.js';

/** Proof's state word before a check, and after an edit: no result for this draft yet. The summary shows it too. */
export const UNCHECKED = 'Not checked yet';
/** What an unchecked Proof says under its state, so a first visit knows what Check page does and where it answers. */
export const UNCHECKED_HINT = 'Run Check page to test this page at 5 widths and in Email and Terminal. '
  + 'Its result shows here.';
/** The same place on a page with no blocks: there is nothing to test, so it says how to start, as the canvas does. */
export const EMPTY_HINT = `${EMPTY_PAGE} There is nothing to check yet. `
  + 'Use Start again on the canvas to bring back the starting blocks.';

/**
 * What the Proof note warns of on the saved page, as it counts it: blocks with starter words or a starter link, and
 * blocks readers won't see. Never throws.
 * @param {import('./standalone-shell.js').Draft | undefined} saved @returns {import('./proof-headline.js').ReaderNotes}
 */
export function readerNotes(saved) {
  try {
    const shown = readerState(/** @type {any} */ (saved?.section), saved?.fields, saved?.values);
    const notes = starterNotes(directBlocks(shown.section), shown.context.doc, saved?.fields);
    return { starters: notes.length, links: !notes.every(({ words }) => words), unseen: shown.gaps.length };
  } catch { return {}; }
}

/**
 * Shows an issue's block on the Web canvas and lands on the field that fixes it (none: the block itself); Back to
 * Proof runs `onBack`. The returned callback retires that button when the proof is replaced.
 * @typedef {(id: string, onBack: () => void, fix?: string) => (() => void) | void} ShowIssue
 */

/**
 * A blocked proof's issues, one row each: its plain sentence, then Show when it names a block.
 * @param {HTMLElement | null} list @param {import('../core/proof-issues.js').ProofIssue[]} issues
 * @param {ShowIssue} show
 */
function showIssueRows(list, issues, show) {
  if (!list) return;
  const doc = list.ownerDocument;
  list.replaceChildren(...issues.map(({ text, blockId, fix, name, type }) => {
    const row = doc.createElement('li');
    row.append(text);
    if (blockId === undefined) return row;
    const button = createShowButton(doc, name || typeName(type), () => {
      if (!button.host.isConnected) return;
      show(blockId, () => backToProof(button.slot), fix);
    });
    button.setDisabled(false);
    row.append(' ', button.host);
    return row;
  }));
}

/** Writes `text` into `node` only when its words change: the status is read aloud, and the same words written again
 * after each save were read again around the edit's own (Not checked yet, its hint, three times an edit).
 * @param {Element} node @param {string} text */
const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };

/** @param {Document} doc @param {ShowIssue} showIssue */
export function mountStandaloneProof(doc, showIssue) {
  const byId = (id) => doc.getElementById(id);
  const proofSurfaces = byId('proof-surfaces');
  const proofIssues = byId('proof-issues');
  const status = byId('proof-status');
  // Check page moves focus here: the ring stays in the window too. Inline, so index.html keeps its budget.
  status.style.scrollMarginBlock = '1rem';
  // A result the shell moves focus to is read by focus, so the region stays quiet until focus leaves it.
  status.addEventListener('focusout', () => status.removeAttribute('aria-live'));
  /** @type {(() => void) | void} */ let retireReturn;
  /** @type {import('./proof-headline.js').SurfaceResults | undefined} the latest Email and Terminal comparison */
  let surfaces;
  /** The Web headline of the clean proof on show, else empty. */
  let cleanWeb = '';
  /** @type {import('./standalone-shell.js').Draft | undefined} the draft of the latest clean proof */
  let checked;

  /** A clean proof's headline follows each new comparison, so it never contradicts the surface note below it. */
  proofSurfaces.addEventListener(SURFACES_EVENT, (/** @type {Event} */ event) => {
    surfaces = /** @type {CustomEvent} */ (event).detail;
    const state = byId('proof-state');
    const text = surfacesHeadline(cleanWeb, surfaces);
    if (cleanWeb && state.textContent !== text) state.textContent = text;
  });

  /** Proof lists the problems on Web only with a check's result. Until then the summary beside the surface switch
   * says what Proof says, so it never counts a problem Proof doesn't show. A blocked result leads with "Blocked".
   * @param {boolean} shown @param {string} [lead] */
  function listSurfaces(shown, lead) {
    if (proofSurfaces.hidden === shown) proofSurfaces.hidden = !shown;
    followProof(doc, shown ? '' : byId('proof-state').textContent ?? '', lead);
  }
  listSurfaces(false);
  const summary = byId('proof-summary');
  let empty = false;
  let held = '';
  const hint = () => held || (empty ? EMPTY_HINT : UNCHECKED_HINT);
  if (byId('proof-state')?.textContent === UNCHECKED && summary && !summary.textContent) {
    summary.textContent = hint();
  }
  /** The hint under Not checked yet follows a change; a held one stays until the hold lifts.
   * @param {() => void} change */
  function swapHint(change) {
    const was = hint();
    change();
    if (byId('proof-state')?.textContent === UNCHECKED && summary && (summary.textContent === was || held)) {
      write(summary, hint());
    }
  }
  /** Whether the saved page has no blocks. @param {boolean} next */
  const showEmpty = (next) => swapHint(() => { empty = next; });
  /** What holds Check page while a save conflict stands, as Publish request says it, or '' once it lifts.
   * @param {string} why */
  const showHeld = (why) => swapHint(() => { held = why; });

  function clearReturn() {
    if (retireReturn) retireReturn();
    retireReturn = undefined;
  }
  /** @type {ShowIssue} */
  const showRow = (id, onBack, fix) => { clearReturn(); retireReturn = showIssue(id, onBack, fix); };

  /** The next step after a publish request sits outside the status region: focus reads it, once. */
  function showNext(text = '') {
    if (text) clearReturn();
    const next = byId('proof-next');
    next.textContent = text;
    next.hidden = !text;
  }

  /** @param {...string} values */
  function showProof(...values) {
    clearReturn();
    placePublish(doc, false);
    cleanWeb = '';
    if (proofIssues) proofIssues.textContent = '';
    showNext();
    if (byId('proof-empty').hidden === Boolean(values[4])) byId('proof-empty').hidden = !values[4];
    // The status is a Tab stop only while it has a result to read; it is announced as a status either way. Not checked
    // yet, it still takes focus from Back to Proof, and keeps it when a save clears the result under it.
    if (values[0] === UNCHECKED || values[0] === 'Checking') {
      if (status.getAttribute('tabindex') !== '-1') status.setAttribute('tabindex', '-1');
      status.removeAttribute('aria-live');
    } else if (status.getAttribute('tabindex') !== '0') status.setAttribute('tabindex', '0');
    if (values[0] === UNCHECKED && !values[1]) values[1] = hint();
    ['state', 'summary', 'parity', 'warnings', 'empty'].forEach((key, i) => {
      write(byId(`proof-${key}`), values[i] ?? '');
    });
    listSurfaces(false);
  }

  /** @param {import('./standalone-shell.js').Draft} saved */
  function showBundle(saved, { bundle, omitted = 0, videoOmitted = 0, headingWarnings = [], findings = [] }) {
    // No blocks, no measure: whatever the check says, the page is not clean, and Publish request stays held.
    if (!saved.section.blocks.length) return showProof(NOTHING_TO_CHECK);
    const widths = new Set(bundle.diffs.map((diff) => diff.width)).size;
    const worst = bundle.diffs.reduce((max, diff) => diff.changed_px > max.changed_px ? diff : max,
      { changed_px: 0 });
    const maxPx = Number(worst.changed_px.toFixed(4));
    const parity = blockedLayoutLine(widths, maxPx, worst.width, worst.changed_px > 1);

    const videoNote = videoOmitted ? 'Video isn’t shown on the live page yet.' : '';
    const emptyNote = omitted === saved.section.blocks.length
      ? 'Readers would see an empty page. Every block is left out.' : '';
    if (bundle.status === 'pass') {
      // "Parity" also names the Email and Terminal comparison, so a clean proof only reports a measured shift.
      const web = cleanHeadline(saved.section.blocks, saved.fields, omitted, headingWarnings.length, saved.values);
      const gone = goneFields(saved.section.blocks, saved.fields, saved.values);
      showProof(surfacesHeadline(web, surfaces), layoutLine(omitted - videoOmitted - gone.length, gone),
        maxPx ? `Largest shift ${maxPx}px (limit 1px).` : '', videoNote, emptyNote);
      const rows = warningRows(saved.section.blocks, headingWarnings);
      if (rows.length) showIssueRows(proofIssues, rows, showRow);
      cleanWeb = web;
      checked = saved;
      listSurfaces(true);
      placePublish(doc, true);
      return;
    }
    // One row per issue, with Show; the notes (reader gaps, starter words, video) follow, as on a clean proof. The
    // layout line leads the summary, right under the headline, where a clean proof says the same of its layout.
    const issues = proofIssueList(bundle.laws, findings,
      asShown(saved.section.blocks, saved.values, saved.fields), saved.fields);
    showProof('Blocked', `${parity} ${blockedSummary(issues.length)}`, '',
      [...headingWarnings, videoNote].filter(Boolean).join('\n'), emptyNote);
    listSurfaces(true, 'Blocked');
    showIssueRows(proofIssues, issues, showRow);
  }

  const focusResult = () => status.focus(/** @type {FocusOptions} */ ({ preventScroll: true, focusVisible: true }));

  /** Shows a check's result and, if focus is `free` and the author hasn't gone on (../element/check-done.js), moves
   * focus to it, in view. Quiet while `show` writes: focus reads it, once.
   * @param {() => void} show @param {boolean} free */
  function showFocused(show, free) {
    const ask = new CustomEvent('bp-agility:result', { cancelable: true, detail: free });
    if (!status.dispatchEvent(ask) || !free) return show();
    status.setAttribute('aria-live', 'off');
    show();
    // `focusVisible` draws the ring after a click too: the ring marks where the result is.
    if (status.getAttribute('tabindex') === '0') focusResult();
    if (doc.activeElement !== status) return status.removeAttribute('aria-live');
    const { top, bottom } = status.getBoundingClientRect();
    const tall = bottom - top > (doc.defaultView?.innerHeight ?? 0);
    status.scrollIntoView({ block: tall ? 'start' : 'nearest', behavior: 'instant' });
  }

  // Focus reads the result and its answer once. Scroll just enough to show the answer, keeping at least
  // three rem of the result above its button when the two won't fit together.
  const showPublished = () => {
    showNext(publishNote(webProblems(surfaces), readerNotes(checked)));
    focusResult();
    const view = doc.defaultView;
    if (!view?.innerHeight || doc.activeElement !== status) return;
    const rem = parseFloat(view.getComputedStyle(doc.documentElement).fontSize);
    const overflow = byId('proof-next').getBoundingClientRect().bottom + rem - view.innerHeight;
    const limit = status.getBoundingClientRect().bottom - 3 * rem;
    const top = Math.min(Math.max(0, overflow), limit);
    if (top) view.scrollBy({ top, behavior: 'instant' });
  };

  return { showNext, showProof, showBundle, showFocused, showPublished, showEmpty, showHeld };
}
