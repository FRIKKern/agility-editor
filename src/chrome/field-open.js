// A panel field with the cursor in it is the author's, as an open text on the canvas is: another layout for the page
// waits until they leave it, also for another one, or have put its words in the page with Enter (docs/TEXT-OWNER.md,
// rule 3).
import { deepActiveElement, hasCanvasFocus } from '../canvas/canvas-focus.js';
import { whenWritten } from '../canvas/composing.js';
import { afterPress } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';

const PANEL = '[data-slot=agility-block-inspector], [data-slot=agility-place-disclosure], '
  + '[data-slot=agility-binding-panel]';
const FIELD = 'textarea, input:not([type=checkbox], [type=file])';
const LAYOUT = '[data-slot=agility-place-disclosure]';
/** Where Enter has put nothing in the page: a field it can't take, or a new field's name. */
const LEFT = '[invalid], [data-changed], [data-slot=agility-binding-panel]';

/** @param {HTMLElement} editor @param {HTMLElement} canvas */
export function openBoxes(editor, canvas) {
  const win = editor.ownerDocument.defaultView, own = editor.closest?.('[data-slot=agility-workspace]');
  const steps = () => (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.(), page = () => steps()?.page;
  /** Whether an app has yet to answer a step. Until then no other is taken. */
  const asks = () => steps()?.busy?.() === true;
  /** The layout that waits, for which field and on which page.
   * @type {{ run: () => void, at: Element, page: unknown } | null} */
  let waits = null;
  /** The page the author came to the field on, or typed the last letter on. An app can bring another one late. */
  let on = page();
  /** The field Enter was pressed in, until its next letter. @type {EventTarget | null} */ let entered = null;
  /** The page it was pressed on, if an app had an earlier step then. The numbers under Layout go in once that is
   * answered, as the layout comes (block-inspector-place.js), but only if all of them can be used, and never in
   * another page by themselves. @type {unknown} */
  let early = null;
  const answered = (/** @type {Element} */ at) => early && early === page() && !asks()
    && !(/** @type {any} */ (at)).readOnly && at.closest(LAYOUT)?.querySelector('[invalid]') === null;
  /** `tabbed`: Tab was the last key, so all that stands in the box it led to is selected. */
  let pressed = false, ending = false, tabbed = false;
  const field = () => {
    const at = deepActiveElement(editor);
    return at?.matches(FIELD) && at.closest(PANEL) && !at.closest('[hidden]') && (!own || own.contains(at))
      && (at !== entered || (at.closest(LEFT) && !answered(at))) ? at : null;
  };
  // The button or block that was pressed to leave the field stays under the press, and the words go in first.
  const over = () => {
    if (!waits || pressed || (waits.at === field() && waits.page === page())
      || afterPress(canvas, later, 'words')) return;
    const { run } = waits, at = /** @type {HTMLInputElement | null} */ (deepActiveElement(editor));
    const was = at?.value, whole = tabbed && at?.localName === 'input' && at.closest(PANEL);
    waits = null;
    gone?.disconnect();
    ending = true; // the field the author is in now holds nothing up
    try { run(); } finally { ending = false; } // it may wait again, for a text that was opened
    // Another value there takes the selection away, and “7” typed over “1” would be “17”.
    if (whole) win.queueMicrotask(() => { if (at.value !== was && at === deepActiveElement(editor)) at.select(); });
  };
  const later = () => { if (waits) win.setTimeout(over); };
  // Enter already finished this number. Recheck it after the app's answer has reached the panel, before the
  // next key or resize can overtake it. A digit typed while waiting clears entered.
  const settled = () => {
    if (waits && entered === waits.at && early === waits.page && waits.at.closest(LAYOUT)) win.queueMicrotask(over);
    else later();
  };
  // A field can go without an event, with its row or its block.
  const gone = win?.MutationObserver && new win.MutationObserver(later);
  const hear = (/** @type {any} */ { type, key, keyCode, buttons, target, isComposing, defaultPrevented: used }) => {
    if (type === 'pointerdown') pressed = true;
    // The release can be lost. Then a key, a move without a button or another window ends the press.
    else if (/up|cancel|key/.test(type) || (type === 'pointermove' && !buttons) || target === win) pressed = false;
    if (key || type === 'pointerdown' || type === 'input') tabbed = key === 'Tab' && !used;
    if (type === 'focusin' || type === 'input') on = page();
    if (type === 'input') {
      entered = null;
      // A letter can come before the layout does. Then the field it is in is the one to wait for.
      if (waits) Object.assign(waits, { at: field() ?? waits.at, page: on });
    }
    // In a box of several lines Enter is a new line, unless the field has used it.
    if (key === 'Enter' && !isComposing && keyCode !== 229 && !target.readOnly
      && (used || target.localName === 'input')) {
      entered = target;
      early = asks() ? page() : null;
    }
    later();
  };
  const listen = (/** @type {'addEventListener' | 'removeEventListener'} */ how) => {
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'blur', 'focusin', 'focusout',
      'input'])
      win?.[how]?.(type, hear, true);
    win?.[how]?.('keydown', hear); // once the field has had it
    for (const type of ['bp-agility:ops', 'bp-agility:error']) editor[how]?.(type, settled);
  };
  listen('addEventListener');
  return {
    /** Brings what the author writes in into view. */
    show() {
      const at = hasCanvasFocus(canvas) ? deepActiveElement(canvas) : field();
      at?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    },
    /** Whether `run` waits until no text, form or panel field is open. @param {() => void} run the last one runs */
    wait(run) {
      if (whenWritten(canvas, run)) return true;
      const at = waits?.at ?? (ending ? null : field());
      if (!at) return false;
      gone?.observe(editor.getRootNode(), { subtree: true, childList: true, attributeFilter: ['hidden'] });
      // Nothing typed since another page came: nothing here is lost. Under Layout the field would go with its cursor,
      // and a number that still stands there would go wherever the cursor is.
      const root = /** @type {ParentNode} */ (own ?? editor.getRootNode());
      const kept = at.closest(LAYOUT) || root.querySelector(`${LAYOUT} [data-changed]`);
      waits = { run, at, page: waits ? waits.page : kept ? page() : on };
      later();
      return true;
    },
    destroy() { waits = null; gone?.disconnect(); listen('removeEventListener'); },
  };
}
