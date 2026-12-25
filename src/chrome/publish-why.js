// The buttons in the standalone page's row while they can't be pressed. A press says why in the bar's line of messages,
// and moves focus to the one next thing to do. It never does that thing, and never what the button does. The button
// keeps its name and its look, and stays disabled to a screen reader. Publish request says the words that describe it
// already; Check page, Undo and Redo what the page waits for, and Undo and Redo also that the host has locked it.
import { EMPTY_SLOT } from '../canvas/empty-page.js';
import { TITLE_FIRST } from '../model/new-page.js';
import { WAITS } from './bar.js';
import { goneOn } from './gone-on.js';
import { putSaid, sayIn } from './said-place.js';
import { NO_EDIT } from './save-lock.js';
import { HOLDS_CHANGES } from './standalone-save-state.js';

const CHECK = ['#check [data-slot=button]'];
// The first thing to mend, or the result itself, as when only the layout differs.
const PROOF = ['#proof-issues [data-slot=button]', '#proof-status'];
const UNDO_FIRST = 'Press Undo reset first', CHECK_FIRST = 'Run Check page first';
/** Said for CHECK_FIRST when it was the press that put a number typed under Layout in the page
 * (block-inspector-place.js). */
export const NUMBER_IN = 'Your number is in the page now, but not published yet. '
  + 'Run Check page, then press Publish request again.';
export const NUMBER_IN_SHORT = 'Number in. Run Check page, then publish.';
/** Once a save that Check page waited for is stored: no check has begun. The first only when nothing is unsaved. */
export const CHECK_AGAIN = ['The page is saved. Press Check page again.', 'Press Check page again.'];
export const CHECK_AGAIN_SHORT = 'Saved. Press Check page again.';
/** Where each reason leads (bar.js, ../element/proof.js, ../element/history-view.js). The others pass by themselves, or
 * have no place on this page: they are only said. @type {Record<string, string[]>} */
export const LEADS = {
  [CHECK_FIRST]: CHECK,
  'Check page couldn’t run. Try again.': CHECK,
  'Fix the issue in Proof first': PROOF,
  'Fix the issues in Proof first': PROOF,
  [TITLE_FIRST]: ['[data-sample=title]'],
  'Retry save first': ['#retry-save [data-slot=button]'],
  'Load the newer version first': ['#load-newer [data-slot=button]'],
  [UNDO_FIRST]: ['#undo-reset [data-slot=button]'],
  'No blocks yet. Use Start again below.': [`[data-slot=${EMPTY_SLOT}] [data-slot=button]`],
};

/** Why Check page is off, or '': the page's own state, for the button has no reason of its own (standalone-shell.js).
 * A page that never loaded says so itself, and one that is stored elsewhere has no check.
 * @param {Element} editor @param {HTMLElement} check */
function checkWaits(editor, check) {
  const saving = editor.getAttribute('draft-saving'), unsaved = editor.getAttribute('draft-unsaved');
  if (!check.hasAttribute('disabled') || check.hasAttribute('data-no-check')) return '';
  if (saving) return saving === 'load' ? WAITS.load : WAITS.save;
  if (unsaved === null) return '';
  if (unsaved === 'conflict') return 'Load the newer version first';
  return unsaved === 'reset' ? UNDO_FIRST : 'Retry save first';
}

/** Why Undo and Redo are off, or '' where there is just nothing to take back. @param {Element} editor */
const stepWaits = (editor) => editor.getAttribute('draft-saving') === 'load' ? WAITS.load
  : editor.hasAttribute('readonly') ? NO_EDIT : '';

/** Call it while Undo and Redo are still in the editor's own bar.
 * @param {{ doc: Document, editor: Element, group: HTMLElement }} ctx `group`: the `agility-publish` group */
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
  /** The button that was answered last, and the reason it was given. @type {HTMLElement | null} */ let asked = null;
  let told = '';
  // A key that is held down has been answered: it presses neither this button again nor the one the focus went to.
  let answered = false;
  doc.addEventListener('keydown', (event) => {
    if (!event.repeat) answered = false;
    else if (answered && event.key === 'Enter') event.preventDefault();
  }, true);
  /** @param {HTMLElement} button @param {string} reason @param {string} words @param {string} [short] */
  const say = (button, reason, words, short) => {
    asked = button;
    told = reason;
    answered = true;
    sayIn(line, words.endsWith('.') ? words : `${words}.`, { short });
    covered();
  };
  const lead = (/** @type {string} */ why) => {
    for (const part of LEADS[why] ?? []) {
      const next = /** @type {HTMLElement | null} */ (doc.querySelector(part));
      next?.focus(/** @type {FocusOptions} */ ({ focusVisible: true }));
      if (next && doc.activeElement === next) return;
    }
  };
  /** Where the focus stood after a press that put a number in the page, until the page changes again.
   * @type {{ focus: Element | null } | null} */ let number = null;
  editor.addEventListener('bp-agility:ops', () => { number = null; });
  let open = false;
  slot.addEventListener('click', () => { open = !slot.hasAttribute('data-disabled'); }, true);
  /** @param {boolean} leads whether focus goes to what comes first */
  const answer = (leads) => {
    const why = note.textContent ?? '';
    if (!slot.hasAttribute('data-disabled') || !slot.title) return;
    if (number && why === CHECK_FIRST) say(slot, slot.title, NUMBER_IN, NUMBER_IN_SHORT);
    else say(slot, slot.title, why);
    if (leads) lead(why);
  };
  slot.addEventListener('click', () => {
    author.start();
    // It could be pressed, and now it waits: only a number that goes in does that.
    number = open && slot.hasAttribute('data-disabled') ? { focus: doc.activeElement } : null;
    answer(true);
  });
  // The bar writes its reason again at every change. Another one ends the answer to the one before. After a wait, as
  // when the press closed a text and so began the save, the author gets the answer that now stands, unless focus has
  // gone to something else. One who has scrolled on is only told: neither focus nor the page moves.
  const follow = () => {
    slot.style.cursor = slot.title ? 'pointer' : '';
    if (asked !== slot || slot.title === told) return;
    const waited = Object.values(WAITS).includes(told), here = () => doc.activeElement === slot;
    asked = null;
    quiet();
    // Not at once: what it leads to is let go with the same save.
    // The Publish request under the result goes when a number goes in: who pressed that stands elsewhere, and is only
    // told.
    if (waited && (here() || number)) setTimeout(() => {
      if (here()) answer(author.still());
      else if (number && doc.activeElement === number.focus) answer(false);
    });
  };
  new Observer(follow).observe(slot, { attributeFilter: ['title'] });
  follow();
  answerOthers({ doc, editor, Observer, say, lead, asked: () => asked, told: () => told,
    end() { asked = null; quiet(); } });
}

/** Check page, Undo and Redo, in the same line. An answer goes with its reason.
 * @param {{ doc: Document, editor: Element, Observer: typeof MutationObserver,
 *   say: (button: HTMLElement, reason: string, words: string, short?: string) => void, lead: (why: string) => void,
 *   asked: () => HTMLElement | null, told: () => string, end: () => void }} ctx */
function answerOthers({ doc, editor, Observer, say, lead, asked, told, end }) {
  const check = doc.getElementById('check'), button = check?.querySelector('button');
  /** Why each is off now, or ''. @type {Map<HTMLElement, () => string>} */ const reasons = new Map();
  for (const step of /** @type {NodeListOf<HTMLElement>} */ (
    editor.querySelectorAll('[data-slot=agility-bar] > [data-slot=toolbar] [data-slot=button]'))) {
    reasons.set(step, () => step.hasAttribute('data-disabled') ? stepWaits(editor) : '');
  }
  if (check && button) {
    reasons.set(button, () => checkWaits(editor, check));
    // A check begins, or the author goes on: then nobody waits to press it again.
    check.addEventListener('action', () => { if (asked() === button) end(); });
    button.addEventListener('focusout', () => setTimeout(() => {
      if (asked() === button && !told() && doc.activeElement !== button) end();
    }));
  }
  for (const [one, why] of reasons) one.addEventListener('click', ({ detail }) => {
    const reason = why();
    // The second press of a double click asks for nothing more.
    if (!reason || (detail > 1 && asked() === one && told() === reason)) return;
    // Some browsers give a button no focus when it is pressed, and it tells whether the author is still there.
    if (one === button) one.focus({ preventScroll: true });
    say(one, reason, reason);
    lead(reason);
  });
  const follow = () => {
    const one = asked(), why = one && reasons.get(one);
    if (!one || !why || why() === told()) return;
    const saved = told() === WAITS.save && one === button && !check?.hasAttribute('disabled');
    end();
    if (!saved || doc.activeElement !== one) return;
    const holds = /** @type {any} */ (editor)[HOLDS_CHANGES]?.();
    if (holds) say(one, '', CHECK_AGAIN[1]); else say(one, '', CHECK_AGAIN[0], CHECK_AGAIN_SHORT);
  };
  const watch = new Observer(follow);
  watch.observe(editor, { attributeFilter: ['draft-saving', 'draft-unsaved', 'readonly'] });
  if (check) watch.observe(check, { attributeFilter: ['disabled'] });
}
