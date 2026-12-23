// While the author writes in a text on the page, the panel at the window's foot is away, and so are Proof, Fill from a
// field and History under it: only the page is left. The panel is away until a block is chosen too. Each keeps its
// room, so nothing on the page moves as they go and come. None of them goes while it holds something the page hasn't
// got, a question or an answer, or the focus: what waits there is seen, and the way to it is open (panel-line-said.js
// says it in the bar too).

import { CHOOSE_HINT } from './block-inspector-markup.js';
import { pressRest } from './press-rest.js';
import { VISUALLY_HIDDEN } from './visually-hidden.js';

/** A text or a form that is open on the canvas. */
export const TEXT = '[data-slot=agility-text], [aria-label="Edit paragraph"][role=group]';
/** What waits in the panel: something wrong or not applied, numbers for Layout, a photo that is being read, and what
 * is asked about the old picture's words. */
const WAITS = ['[data-block-type]:not([hidden]) ui-field[invalid]:not([hidden])',
  'ui-field[data-changed]:not([hidden])', 'ui-button[aria-label=Apply]:not([disabled])',
  'ui-button[aria-label="Apply layout"]:not([disabled])', '[data-agility-unsaved=true]',
  '[data-block-type]:not([hidden]) [data-slot=agility-picture-note]:not([hidden]) ui-button:not([disabled])'].join();
/** The lines that tell the author something, in any of them, for as long as they have words: what went wrong, words
 * left with another block, blank rows that are left out, what became of a photo or a field. Not Proof's (UNCHECKED),
 * nor the one that stands under a picture without a description. */
const TELLS = ['[role=alert]', '[role=status]:not(#proof-status, [data-slot=agility-picture-note])',
  ...['block-errors', 'list-note', 'form-note'].map((slot) => `[data-slot=agility-${slot}]`)].join();
/** Under the panel, and what waits in each: what to do after a publish request; a field that is chosen and not yet
 * filled from, a type that is picked, a name with something wrong, a question about what the field holds, or a field
 * that is gone. */
const UNDER = {
  '.panel:has(> #proof-status)': '#proof-next:not([hidden])',
  '#field-binding': ['ui-button[aria-label="Fill this block"]:not([disabled])', 'ui-select[data-picked]',
    'ui-field[invalid]', '[aria-label="Existing field content"] > *',
    'ui-button[aria-label^="Add field “"]:not([hidden])'].join(),
  '[data-slot=agility-history-panel]': '',
};
/** What Proof says before a check and after an edit (standalone-proof.js). Anything else is a check or its answer. */
const UNCHECKED = 'Not checked yet';

/** @param {Element} part */
const tells = (part) => [...part.querySelectorAll(TELLS)].some((node) => !node.closest('[hidden]')
  && node.textContent?.trim());
/** @type {WeakMap<Element, () => void>} */ const parts = new WeakMap();
/** Brings the panel up at once, before something puts the focus in it: what isn't seen takes no focus. It stays as long
 * as it has the focus. @param {Element} inspector */
export const bringUp = (inspector) => parts.get(inspector)?.();

/** So much of a block that was pressed with the mouse is still seen over the panel as it comes up, in px. */
const SEEN = 24;

/** What a screen reader finds in the panel's place while it is away. */
export const PLACE = `${CHOOSE_HINT} It is away while you write.`;

/** @param {{ doc: Document, editor: Element, inspector?: Element | null }} ctx */
export function mountPanelAway({ doc, editor, inspector }) {
  const win = doc.defaultView, aside = /** @type {HTMLElement | null | undefined} */ (inspector);
  if (!win?.MutationObserver || !aside) return;
  const rest = pressRest(editor);
  rest.keepOff(aside);
  let leaving = false, low = false, line = false;
  /** After a press with the mouse the page never scrolls (block-inspector-row.js). Where the block stands so low that
   * the panel would cover it all, the panel waits until the author scrolls it up, or goes on by key. The page can
   * always scroll so far: the panel has its own room under it. */
  const covers = () => {
    const { selected = [] } = /** @type {{ selected?: string[] }} */ (/** @type {unknown} */ (editor));
    const [id, other] = selected;
    if (!id || other || !rest.byMouse()) return false;
    const block = [...editor.querySelectorAll('[data-slot=agility-block]')]
      .find((node) => node.getAttribute('data-block-id') === id)?.getBoundingClientRect();
    return Boolean(block?.height) && block.top < win.innerHeight
      && aside.getBoundingClientRect().top - Math.max(0, block.top) < SEEN;
  };
  const canvas = () => /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-canvas]'));
  const place = doc.createElement('div');
  place.setAttribute('role', 'complementary');
  place.setAttribute('aria-label', aside.getAttribute('aria-label') ?? 'Inspector');
  place.style.cssText = `position:absolute;${VISUALLY_HIDDEN}`;
  place.textContent = PLACE;
  place.hidden = true;
  aside.parentElement?.append(place);
  /** Where words are being composed, for as long as that is there. @type {Element | null} */ let composing = null;

  /** The focus is in it, on something that is still there: a field goes with its block. */
  const held = () => aside.contains(doc.activeElement) && !doc.activeElement?.closest('[hidden]');
  const waits = () => held() || tells(aside)
    || Boolean(composing?.isConnected && !composing.closest('[hidden]'))
    || Boolean(aside.querySelector(WAITS));
  /** @param {HTMLElement} part @param {string} own */
  const holds = (part, own) => part.contains(doc.activeElement) || tells(part)
    || Boolean(own && part.querySelector(own))
    || [...part.querySelectorAll('input, textarea')].some((box) => /** @type {HTMLInputElement} */ (box).value)
    || (part.querySelector('#proof-state')?.textContent ?? UNCHECKED) !== UNCHECKED;
  /** @param {HTMLElement} part @param {boolean} away */
  function show(part, away) {
    // A press that chooses a block, or closes a text, may be just where it comes up: then it waits (press-rest.js). So
    // it does until a carried block has landed, also when an app must decide first (../canvas/held-blocks.js).
    if (away ? leaving : line && (rest.resting() || editor.querySelector('[data-held]'))) return;
    if (part.style.visibility !== (away ? 'hidden' : '')) part.style.visibility = away ? 'hidden' : '';
  }
  function sync() {
    // From 1660 px the panel is a column beside the page, and covers nothing.
    line = aside.hasAttribute('data-line');
    const writing = line && Boolean(editor.querySelector(TEXT));
    const none = line && !(/** @type {{ selected?: string[] }} */ (/** @type {unknown} */ (editor)).selected?.length);
    const away = (none || writing) && !waits();
    // The focus was on what has gone with the block: it goes to the page, and not to nothing.
    if (away && !leaving && aside.contains(doc.activeElement)) canvas()?.focus({ preventScroll: true });
    low = line && !away && aside.style.visibility === 'hidden' && !waits() && covers();
    if (!low) show(aside, away);
    // The panel is a place on the page that a screen reader goes to by name. That stays, and says what it is for.
    place.hidden = aside.style.visibility !== 'hidden';
    for (const [at, own] of Object.entries(UNDER)) {
      const part = /** @type {HTMLElement | null} */ (doc.querySelector(at));
      if (part) show(part, writing && !holds(part, own));
    }
  }

  const under = () => Object.keys(UNDER).map((at) => /** @type {HTMLElement | null} */ (doc.querySelector(at)));
  const up = () => { for (const part of [aside, ...under()]) if (part) part.style.visibility = ''; };
  parts.set(aside, () => {
    up();
    win.queueMicrotask(sync);
  });
  // A button may lead to a field in what is away, as Go to, Show and Show result do. That is there before the button
  // acts, and away again before anything is drawn if nothing of it was wanted. (A microtask would come too early.)
  win.addEventListener('click', ({ target }) => {
    if (/** @type {Element} */ (target).closest?.('[data-slot=agility-canvas]')) return;
    up();
    win.setTimeout(sync); // a button may keep its click to itself
  }, true);
  win.addEventListener('click', sync);
  rest.over(() => sync());
  win.addEventListener('scroll', () => { if (low) sync(); }, { passive: true });
  win.addEventListener('keydown', ({ key, ctrlKey, metaKey }) => {
    // Tab goes on to what is away, from the text, the page or beside it: that is there before the browser looks for it.
    if (key !== 'Tab' || ctrlKey || metaKey) return; // Option+Tab is Safari's way to the buttons
    leaving = true;
    up();
    win.setTimeout(arrived); // also when the focus leaves the page
  }, true);
  const arrived = () => {
    leaving = false;
    win.queueMicrotask(sync);
  };
  aside.addEventListener('compositionstart', ({ target }) => { composing = /** @type {Element} */ (target); });
  aside.addEventListener('compositionend', () => { composing = null; });
  for (const type of ['select', 'ops']) editor.addEventListener(`bp-agility:${type}`, () => win.queueMicrotask(sync));
  doc.addEventListener('focusin', arrived);
  doc.addEventListener('focusout', () => win.queueMicrotask(sync));
  doc.addEventListener('input', () => win.queueMicrotask(sync));
  const watch = new win.MutationObserver(sync);
  // Enter goes on from one text to the next in one go, so nothing blinks.
  watch.observe(editor, { subtree: true, childList: true });
  watch.observe(aside, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['data-line', 'invalid', 'disabled', 'hidden', 'data-changed', 'data-agility-unsaved'] });
  // A check answers, or a question comes, while the author writes.
  for (const below of doc.querySelectorAll('.details, [data-slot=agility-history-panel]')) watch.observe(below,
    { subtree: true, childList: true, characterData: true,
      attributeFilter: ['hidden', 'invalid', 'disabled', 'data-picked'] });
  sync();
}
