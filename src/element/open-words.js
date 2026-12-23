// Words in an editor that is still open on the page aren't in the document yet, so a save doesn't take them.
//
// An editor takes part with one attribute on its own element: data-agility-unsaved="true" while it holds changes that
// aren't in the document, "false" while it doesn't. It sets "false" when it opens and keeps the attribute until it
// closes. Taken off the page, it no longer counts. Nothing else about it matters: no event, value or title.
// The canvas text box and the paragraph form don't do so yet, so what they hold is worked out here.

import { TEXTS, textsOn } from '../canvas/open-texts.js';
import { flushText } from '../canvas/text-box.js';

export { holdsRecovered, RECOVERED } from './recovered-text.js';

export const UNSAVED = 'data-agility-unsaved';
const FORM = '[aria-label="Edit paragraph"][role=group]';
const BOX = '[data-slot=agility-text]';
const CANVAS = '[data-slot=agility-canvas]';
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
  /** Texts whose box a redraw has taken, on their way to the next place. */
  const away = () => [...root.querySelectorAll(CANVAS)].flatMap((canvas) => [...textsOn(canvas)])
    .filter((box) => !box.isConnected);
  /** `which`: only the open text on the canvas, or only what isn't that. @param {'text' | 'rest'} [which] */
  const changed = (which) => !destroyed && [...root.querySelectorAll(EDITORS), ...away()].some((editor) =>
    (!which || editor.matches(BOX) === (which === 'text')) && holds(editor));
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
  root.addEventListener(TEXTS, tell, true);
  root.addEventListener('input', typed, true);
  root.addEventListener('click', pressing, true);
  root.addEventListener('click', pressed);
  return {
    get changed() { return changed(); },
    holds: changed,
    /** The text box that is open and what stands in it now, with words of its own or not yet. */
    get text() {
      const box = /** @type {HTMLTextAreaElement | null} */ (root.querySelector(BOX));
      return { box, value: box?.value };
    },
    /** Whether an editor other than the text box holds changes. Ending the box draws the canvas anew, and would take
     * them away. */
    get others() { return changed('rest'); },
    /** Ends an open text box as when focus leaves it. What it held is in the document a moment later. */
    endText() { flushText(/** @type {HTMLElement} */ (root)); },
    destroy() {
      destroyed = true;
      observer.disconnect();
      root.removeEventListener(TEXTS, tell, true);
      root.removeEventListener('input', typed, true);
      root.removeEventListener('click', pressing, true);
      root.removeEventListener('click', pressed);
    },
  };
}

export const OPEN = 'Finish or cancel the edit that is open first.';
/** Why the page can't be opened again just now, or '' when it can. Asked before it is fetched, and as it comes.
 * @param {ReturnType<typeof openWords>} open @param {{ box: unknown, value: unknown }} text `open.text` at the start
 * @param {{ discard: boolean, dirty: boolean, moved: boolean }} page `moved`: it isn't as it was at the start */
export function keepsPage(open, text, { discard, dirty, moved }) {
  if (!discard) return dirty || open.changed || moved ? 'Save your changes before reopening.' : '';
  if (moved) return 'The page was changed while it was being opened. It is still here, so try again.';
  // An author who has a text box open may be writing. It isn't closed under their fingers when the page comes.
  const { box, value } = open.text;
  if (box && (box !== text.box || value !== text.value))
    return 'A text was opened or changed while the page was being opened. It is still here, so try again.';
  return open.others ? OPEN : '';
}

/** Says once that `typing`, `toSave` or `unsaved` has turned: by an edit, words in an open editor, or an answer.
 * @param {HTMLElement} editor @param {() => boolean[] | false} answers false once nobody is to hear
 * @returns {() => void} called whenever one of them may have */
export function tellTurns(editor, answers) {
  let told = String([false, false, false]);
  return () => {
    const now = answers();
    if (!now || String(now) === told) return;
    told = String(now);
    editor.dispatchEvent(new CustomEvent('bp-agility:unsaved', { bubbles: true }));
  };
}
