// Words in an editor that is still open on the page aren't in the document yet, so a save doesn't take them.
//
// An editor takes part with one attribute on its own element: data-agility-unsaved="true" while it holds changes that
// aren't in the document, "false" while it doesn't. It sets "false" when it opens and keeps the attribute until it
// closes. Taken off the page, it no longer counts. Nothing else about it matters: no event, value or title.
// The canvas text box and the paragraph form don't do so yet, so what they hold is worked out here.

import { flushText } from '../canvas/text-edit.js';

export const UNSAVED = 'data-agility-unsaved';
/** The numbers typed under Layout that aren't in the page, valid or not. Layout marks them itself
 * (../chrome/place-inspector.js), a moment after the key. */
export const NUMBERS = '[data-slot=agility-place-disclosure] ui-field[data-changed]';
const FORM = '[aria-label="Edit paragraph"][role=group]';
const BOX = '[data-slot=agility-text]';
const EDITORS = `[${UNSAVED}], ${FORM}, ${BOX}`;

/** Whether an open editor under `root` holds changes, worked out when asked. `onChange` is told when it turns.
 * @param {Element} root @param {() => void} onChange */
export function openWords(root, onChange) {
  /** @type {WeakSet<Element>} */ const touched = new WeakSet();
  /** @type {Node | undefined} */ let before;
  let told = false, destroyed = false;

  /** @param {Element} editor */
  function holds(editor) {
    const own = editor.getAttribute(UNSAVED);
    if (own !== null) return own !== 'false';
    if (editor.querySelector(`[${UNSAVED}]`)) return false; // the part inside speaks for it
    // The canvas puts a refused box back as a new one, with the reason in its title. "Cannot be empty" is no refusal.
    const refused = editor.hasAttribute('title') && !editor.hasAttribute('aria-invalid');
    return touched.has(editor) || refused;
  }
  const changed = () => !destroyed && [...root.querySelectorAll(EDITORS)].some(holds);
  function tell() {
    if (destroyed || changed() === told) return;
    told = !told;
    onChange();
  }

  /** @param {Event} event */
  const editorOf = (event) => /** @type {Element} */ (event.target).closest(`${FORM}, ${BOX}`);
  /** The form shows its words, with their marks, in the paragraph right before it. @param {Element | null} editor */
  const shown = (editor) => editor?.matches(FORM) ? editor.previousElementSibling : null;
  /** @param {Event} event */
  function typed(event) {
    const editor = editorOf(event);
    if (editor) touched.add(editor);
    tell();
  }
  /** @param {Event} event */
  function pressing(event) { before = shown(editorOf(event))?.cloneNode(true); }
  // Italic and Apply link change the words' marks without any typing. Cancel and Apply close the form.
  /** @param {Event} event */
  function pressed(event) {
    const editor = editorOf(event);
    if (before && editor?.isConnected && !shown(editor)?.isEqualNode(before)) touched.add(editor);
    tell();
  }
  const observer = new (root.ownerDocument.defaultView.MutationObserver)(tell);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [UNSAVED] });
  root.addEventListener('input', typed, true);
  root.addEventListener('click', pressing, true);
  root.addEventListener('click', pressed);
  return {
    get changed() { return changed(); },
    /** The text box that is open and what stands in it now, with words of its own or not yet. */
    get text() {
      const box = /** @type {HTMLTextAreaElement | null} */ (root.querySelector(BOX));
      return { box, value: box?.value };
    },
    /** Whether an editor other than the text box holds changes. Ending the box draws the canvas anew, and would take
     * them away. */
    get others() { return [...root.querySelectorAll(EDITORS)].some((each) => !each.matches(BOX) && holds(each)); },
    /** Ends an open text box as when focus leaves it. What it held is in the document a moment later. */
    endText() { flushText(/** @type {HTMLElement} */ (root)); },
    destroy() {
      destroyed = true;
      observer.disconnect();
      root.removeEventListener('input', typed, true);
      root.removeEventListener('click', pressing, true);
      root.removeEventListener('click', pressed);
    },
  };
}

/** The numbers typed under Layout in `root`: whether there are any, worked out when asked, until `signal` ends it.
 * `onChange` is told as one is marked or no longer is: a listener for keys on the page would run before the mark.
 * @param {Element} root @param {AbortSignal} signal @param {() => void} onChange */
export function typedNumbers(root, signal, onChange) {
  const marks = new (root.ownerDocument.defaultView.MutationObserver)(onChange);
  marks.observe(root, { subtree: true, attributes: true, attributeFilter: ['data-changed'] });
  signal.addEventListener('abort', () => marks.disconnect(), { once: true });
  return { get typed() { return !signal.aborted && Boolean(root.querySelector(NUMBERS)); } };
}

/** Says `bp-agility:unsaved` once each time one of `now` has turned: by an edit, words in an open editor, a number, or
 * an answer. Until `signal` ends it. Nothing is unsaved at first. Each of `now` stands for itself: `app.unsaved` is not
 * one of them, as a number keeps it true, and an app that saves by itself must hear of an edit beside the number too.
 * @param {Element} editor @param {AbortSignal} signal @param {() => boolean[]} now
 * @returns {(again?: boolean) => void} `again`: say it also when nothing has turned */
export function tellTurns(editor, signal, now) {
  let told = String(now().map(() => false));
  return (again = false) => {
    if (signal.aborted) return;
    const next = String(now());
    if (next === told && !again) return;
    told = next;
    editor.dispatchEvent(new CustomEvent('bp-agility:unsaved', { bubbles: true }));
  };
}

export const OPEN = 'Finish or cancel the edit that is open first.';
/** Why the page can't be opened again just now, or '' when it can. Asked before it is fetched, and as it comes.
 * @param {ReturnType<typeof openWords>} open @param {{ box: unknown, value: unknown }} text `open.text` at the start
 * @param {{ discard: boolean, dirty: boolean, moved: boolean, number: boolean }} page `moved`: it isn't as it was at
 * the start. `number`: one typed under Layout isn't applied. A save doesn't take it */
export function keepsPage(open, text, { discard, dirty, moved, number }) {
  if (!discard) return dirty || open.changed || moved ? 'Save your changes before reopening.' : number ? OPEN : '';
  if (moved) return 'The page was changed while it was being opened. It is still here, so try again.';
  // An author who has a text box open may be writing. It isn't closed under their fingers when the page comes.
  const { box, value } = open.text;
  if (box && (box !== text.box || value !== text.value))
    return 'A text was opened or changed while the page was being opened. It is still here, so try again.';
  return open.others ? OPEN : '';
}
