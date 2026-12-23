// While the author writes in a text on the page, the panel at the window's foot is away, and so are Proof, Fill from a
// field and History under it: only the page is left. Each keeps its room, so nothing on the page moves as they go and
// come. None of them goes while it holds something the page hasn't got, a question or an answer, or the focus: what
// waits there is seen, and the way to it is open (panel-line-said.js says it in the bar too).

/** A text or a form that is open on the canvas. */
const TEXT = '[data-slot=agility-text], [aria-label="Edit paragraph"][role=group]';
/** What waits in the panel: something wrong or not applied, numbers for Layout, a photo that is being read, and what is
 * asked about the old picture's words. */
const WAITS = ['[data-block-type]:not([hidden]) ui-field[invalid]:not([hidden])',
  'ui-field[data-changed]:not([hidden])', 'ui-button[aria-label=Apply]:not([disabled])',
  'ui-button[aria-label="Apply layout"]:not([disabled])', '[data-agility-unsaved=true]',
  '[data-block-type]:not([hidden]) [data-slot=agility-picture-note]:not([hidden]) ui-button:not([disabled])'].join();
/** Words left with another block, which it says. */
const SAID = '[data-slot=agility-block-errors]';
/** Under the panel, and what waits in each: a check that runs or has answered, with what to do next; a name or a title
 * the author has typed for a field, something wrong with it, or a question about what the field holds. */
const UNDER = {
  '.panel:has(> #proof-status)': '#proof-status[tabindex="0"], #proof-next:not([hidden])',
  '#field-binding': 'ui-field[invalid], [aria-label="Existing field content"] > *',
  '[data-slot=agility-history-panel]': '',
};
const RUNS = '#check [data-pending]', NOTE = '#field-binding > section > p[role=status]:last-child';

/** Something is told as wrong, as why a photo wasn't added. @param {Element} part */
const alerts = (part) => [...part.querySelectorAll('[role=alert]')].some((node) => !node.closest('[hidden]')
  && node.textContent?.trim());
/** @type {WeakMap<Element, () => void>} */ const parts = new WeakMap();
/** Brings the panel up at once, before something puts the focus in it: what isn't seen takes no focus. It stays as long
 * as it has the focus. @param {Element} inspector */
export const bringUp = (inspector) => parts.get(inspector)?.();

/** @param {{ doc: Document, editor: Element, inspector?: Element | null }} ctx */
export function mountPanelAway({ doc, editor, inspector }) {
  const win = doc.defaultView, aside = /** @type {HTMLElement | null | undefined} */ (inspector);
  if (!win?.MutationObserver || !aside) return;
  let pressed = false;
  /** Where words are being composed, for as long as that is there. @type {Element | null} */ let composing = null;

  const waits = () => aside.contains(doc.activeElement) || alerts(aside)
    || Boolean(composing?.isConnected && !composing.closest('[hidden]'))
    || Boolean(aside.querySelector(WAITS) || aside.querySelector(SAID)?.textContent);
  /** @param {HTMLElement} part @param {string} own */
  const holds = (part, own) => part.contains(doc.activeElement) || alerts(part)
    || Boolean(own && part.querySelector(own))
    || [...part.querySelectorAll('input, textarea')].some((box) => /** @type {HTMLInputElement} */ (box).value)
    || (part.id === 'field-binding' ? Boolean(doc.querySelector(NOTE)?.textContent)
      : Boolean(part.querySelector('#proof-status') && doc.querySelector(RUNS)));
  /** @param {HTMLElement} part @param {boolean} away */
  function show(part, away) {
    // A press that closes the text may be just where it comes back: then it waits until that press has ended.
    if (pressed && !away) return;
    if (part.style.visibility !== (away ? 'hidden' : '')) part.style.visibility = away ? 'hidden' : '';
  }
  function sync() {
    // From 1660 px the panel is a column beside the page, and covers nothing.
    const writing = aside.hasAttribute('data-line') && Boolean(editor.querySelector(TEXT));
    show(aside, writing && !waits());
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
  win.addEventListener('pointerdown', () => { pressed = true; }, true);
  // A press whose end never came, as when a menu took it, leaves nothing behind.
  win.addEventListener('keydown', () => { pressed = false; }, true);
  for (const type of ['pointerup', 'pointercancel', 'blur']) win.addEventListener(type, () => {
    pressed = false;
    win.setTimeout(sync); // after the click
  });
  aside.addEventListener('compositionstart', ({ target }) => { composing = /** @type {Element} */ (target); });
  aside.addEventListener('compositionend', () => { composing = null; });
  for (const type of ['focusin', 'focusout']) doc.addEventListener(type, () => win.queueMicrotask(sync));
  doc.addEventListener('input', () => win.queueMicrotask(sync));
  const watch = new win.MutationObserver(sync);
  // Enter goes on from one text to the next in one go, so nothing blinks.
  watch.observe(editor, { subtree: true, childList: true });
  watch.observe(aside, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['data-line', 'invalid', 'disabled', 'hidden', 'data-changed', 'data-agility-unsaved'] });
  // A check answers, or a question comes, while the author writes.
  const details = doc.querySelector('.details');
  if (details) watch.observe(details, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['hidden', 'invalid', 'tabindex'] });
  const check = doc.getElementById('check');
  if (check) watch.observe(check, { subtree: true, attributeFilter: ['data-pending'] });
  sync();
}
