// While the author writes in a text on the page, the panel at the window's foot is away, and so are Proof, Fill from a
// field and History under it: only the page is left. The panel is away until a block is chosen too. Each keeps its
// room, so nothing on the page moves as they go and come. None of them goes while it holds something the page hasn't
// got, a question or an answer, or the focus: what waits there is seen, and the way to it is open (panel-line-said.js
// says it in the bar too).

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

/** How long a press on the page keeps the panel from coming up, in ms: the second press of a double-click may land
 * just where it would stand. And how long, and how near in px, a press on the panel is still that second one. */
const REST = 300, SECOND = 800, NEAR = 24;

/** Told on the panel as it comes up. */
export const CAME = 'agility:panel-came';

/** @param {{ doc: Document, editor: Element, inspector?: Element | null }} ctx */
export function mountPanelAway({ doc, editor, inspector }) {
  const win = doc.defaultView, aside = /** @type {HTMLElement | null | undefined} */ (inspector);
  if (!win?.MutationObserver || !aside) return;
  let pressed = false, leaving = false, swallowed = false, here = false;
  /** The last press on the page. */ let last = { x: 0, y: 0, at: -Infinity };
  /** Runs while the second press of a double-click may still come. @type {number | undefined} */ let resting;
  const canvas = () => /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-canvas]'));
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
    // A press that chooses a block, or closes a text, may be just where it comes up. Then it waits until that press
    // and a second one are over.
    if (away ? leaving : pressed || resting !== undefined) return;
    if (part.style.visibility !== (away ? 'hidden' : '')) part.style.visibility = away ? 'hidden' : '';
  }
  function sync() {
    // From 1660 px the panel is a column beside the page, and covers nothing.
    const line = aside.hasAttribute('data-line'), writing = line && Boolean(editor.querySelector(TEXT));
    const none = line && !(/** @type {{ selected?: string[] }} */ (/** @type {unknown} */ (editor)).selected?.length);
    const away = (none || writing) && !waits();
    // The focus was on what has gone with the block: it goes to the page, and not to nothing.
    if (away && !leaving && aside.contains(doc.activeElement)) canvas()?.focus({ preventScroll: true });
    show(aside, away);
    const was = here;
    here = !away && aside.style.visibility !== 'hidden';
    if (here && !was) aside.dispatchEvent(new win.Event(CAME));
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
  const rested = () => {
    win.clearTimeout(resting);
    resting = undefined;
  };
  // A slower second press finds the panel there. It was meant for the words, so it is no press on Delete block. That is
  // over with the press itself: a click that comes without a pointer, as from a screen reader, always counts.
  win.addEventListener('pointerup', () => { if (swallowed) win.setTimeout(() => { swallowed = false; }, 100); }, true);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) {
    win.addEventListener(type, (event) => {
      const { target, clientX, clientY, timeStamp } = /** @type {MouseEvent} */ (event);
      if (type === 'pointerdown') swallowed = aside.contains(/** @type {Node} */ (target))
        && timeStamp - last.at < SECOND && Math.hypot(clientX - last.x, clientY - last.y) <= NEAR;
      if (!swallowed || !aside.contains(/** @type {Node} */ (target))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }
  win.addEventListener('pointercancel', () => { swallowed = false; }, true);
  win.addEventListener('pointerdown', ({ target, clientX: x, clientY: y, timeStamp: at }) => {
    pressed = true;
    rested();
    last = canvas()?.contains(/** @type {Node} */ (target)) ? { x, y, at } : { ...last, at: -Infinity };
  }, true);
  // A press whose end never came, as when a menu took it, leaves nothing behind.
  win.addEventListener('keydown', ({ key, ctrlKey, metaKey }) => {
    pressed = swallowed = false;
    rested();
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
  for (const type of ['pointerup', 'pointercancel', 'blur']) win.addEventListener(type, ({ target }) => {
    if (type === 'blur' && target !== win) return; // something on the page lost the focus, as it does in a press
    pressed = false;
    rested();
    if (type === 'blur' || last.at === -Infinity) win.setTimeout(sync); // after the click
    else resting = win.setTimeout(() => {
      resting = undefined;
      sync();
    }, REST);
  }, true);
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
