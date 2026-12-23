// While the author writes in a text on the page, the panel at the window's foot is away: only the page is left. It
// keeps its room, so nothing on the page moves as it goes and comes. It never goes while it holds something the page
// hasn't got, or the focus: what waits there is seen, and the way to it is open (panel-line-said.js says it in the bar
// too).

/** A text or a form that is open on the canvas. */
const TEXT = '[data-slot=agility-text], [aria-label="Edit paragraph"][role=group]';
/** What waits in the panel: something wrong or not applied, numbers for Layout, a photo that is being read. */
const WAITS = ['[data-block-type]:not([hidden]) ui-field[invalid]:not([hidden])',
  'ui-field[data-changed]:not([hidden])', 'ui-button[aria-label=Apply]:not([disabled])',
  'ui-button[aria-label="Apply layout"]:not([disabled])', '[data-agility-unsaved=true]'].join();
/** Words left with another block, which it says. */
const SAID = '[data-slot=agility-block-errors]';

/** @param {{ doc: Document, editor: Element, inspector?: Element | null }} ctx */
export function mountPanelAway({ doc, editor, inspector }) {
  const win = doc.defaultView, aside = /** @type {HTMLElement | null | undefined} */ (inspector);
  if (!win?.MutationObserver || !aside) return;
  let pressed = false, composing = false;

  const waits = () => composing || aside.contains(doc.activeElement)
    || Boolean(aside.querySelector(WAITS) || aside.querySelector(SAID)?.textContent);
  function sync() {
    // From 1660 px it is a column beside the page, and covers nothing.
    const away = aside.hasAttribute('data-line') && Boolean(editor.querySelector(TEXT)) && !waits();
    // A press that closes the text may be just where the panel comes back: then it waits until that press has ended.
    if (pressed && !away) return;
    if (aside.style.visibility !== (away ? 'hidden' : '')) aside.style.visibility = away ? 'hidden' : '';
  }

  win.addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const type of ['pointerup', 'pointercancel', 'blur']) win.addEventListener(type, () => {
    pressed = false;
    win.setTimeout(sync); // after the click
  });
  aside.addEventListener('compositionstart', () => { composing = true; });
  aside.addEventListener('compositionend', () => { composing = false; });
  for (const type of ['focusin', 'focusout']) doc.addEventListener(type, () => win.queueMicrotask(sync));
  const watch = new win.MutationObserver(sync);
  // Enter goes on from one text to the next in one go, so nothing blinks.
  watch.observe(editor, { subtree: true, childList: true });
  watch.observe(aside, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['data-line', 'invalid', 'disabled', 'hidden', 'data-changed', 'data-agility-unsaved'] });
  sync();
}
