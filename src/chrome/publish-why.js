// Publish request on the standalone page while it can't be pressed. A press says why in the bar's line of messages, in
// the words that describe the button already, and moves focus to the one next thing to do. It never does that thing,
// and never publishes. The button keeps its name and stays disabled to a screen reader; its reason is its description.
import { EMPTY_SLOT } from '../canvas/empty-page.js';
import { TITLE_FIRST } from '../model/new-page.js';
import { WAITS } from './bar.js';
import { goneOn } from './gone-on.js';
import { putSaid, sayIn } from './said-place.js';

const CHECK = ['#check [data-slot=button]'];
// The first thing to mend, or the result itself, as when only the layout differs.
const PROOF = ['#proof-issues [data-slot=button]', '#proof-status'];
/** Where each reason leads (bar.js, ../element/proof.js, ../element/history-view.js). The others pass by themselves, or
 * have no place on this page: they are only said. @type {Record<string, string[]>} */
export const LEADS = {
  'Run Check page first': CHECK,
  'Check page couldn’t run. Try again.': CHECK,
  'Fix the issue in Proof first': PROOF,
  'Fix the issues in Proof first': PROOF,
  [TITLE_FIRST]: ['[data-sample=title]'],
  'Retry save first': ['#retry-save [data-slot=button]'],
  'Load the newer version first': ['#load-newer [data-slot=button]'],
  'No blocks yet. Use Start again below.': [`[data-slot=${EMPTY_SLOT}] [data-slot=button]`],
};

/** @param {{ doc: Document, editor: Element, group: HTMLElement }} ctx `group`: the `agility-publish` group */
export function mountPublishWhy({ doc, editor, group }) {
  const slot = /** @type {HTMLElement | null} */ (group.querySelector('[data-slot=button]'));
  const note = group.querySelector('small'), Observer = doc.defaultView?.MutationObserver;
  if (!slot || !note || !Observer) return;
  const line = doc.createElement('p');
  line.dataset.slot = 'agility-publish-why';
  line.style.cssText = 'margin:0;min-width:0';
  const quiet = () => { if (line.textContent) sayIn(line, ''); };
  if (!putSaid(editor, [line], 'answer', { fits: true, empty: quiet })) return;
  // Once something else is said in its place, it doesn't come back. An error that stands is the reason itself: it
  // keeps the place, and this is only read out.
  const box = /** @type {HTMLElement} */ (line.parentElement), covered = () => { if (box.hidden) quiet(); };
  new Observer(covered).observe(box, { attributeFilter: ['hidden'] });
  // In reach of Tab also while it waits, so that its reason is read there.
  slot.closest('ui-button')?.setAttribute('focusable-when-disabled', '');
  const author = goneOn(/** @type {Window} */ (doc.defaultView));
  /** The reason that was answered. */ let told = '';
  /** @param {boolean} leads whether focus goes to what comes first */
  const answer = (leads) => {
    const why = note.textContent ?? '';
    if (!slot.hasAttribute('data-disabled') || !slot.title) return;
    told = slot.title;
    sayIn(line, why.endsWith('.') ? why : `${why}.`);
    covered();
    if (leads) for (const part of LEADS[why] ?? []) {
      const next = /** @type {HTMLElement | null} */ (doc.querySelector(part));
      next?.focus(/** @type {FocusOptions} */ ({ focusVisible: true }));
      if (next && doc.activeElement === next) return;
    }
  };
  slot.addEventListener('click', () => {
    author.start();
    answer(true);
  });
  // The bar writes its reason again at every change. Another one ends the answer to the one before. After a wait, as
  // when the press closed a text and so began the save, the author gets the answer that now stands, unless focus has
  // gone to something else. One who has scrolled on is only told: neither focus nor the page moves.
  const follow = () => {
    slot.style.cursor = slot.title ? 'pointer' : '';
    if (slot.title === told) return;
    const waited = Object.values(WAITS).includes(told), here = () => doc.activeElement === slot;
    told = '';
    quiet();
    // Not at once: what it leads to is let go with the same save.
    if (waited && here()) setTimeout(() => { if (here()) answer(author.still()); });
  };
  new Observer(follow).observe(slot, { attributeFilter: ['title'] });
  follow();
}
