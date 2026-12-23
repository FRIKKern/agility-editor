// Words in an editor that is still open on the page aren't in the document yet, so a save doesn't take them.
//
// An editor takes part with one attribute on its own element: data-agility-unsaved="true" while it holds changes that
// aren't in the document, "false" while it doesn't. It sets "false" when it opens and keeps the attribute until it
// closes. Taken off the page, it no longer counts. Nothing else about it matters: no event, value or title.
// The canvas text box and the paragraph form don't do so yet, so what they hold is worked out here.

import { TEXTS, textsOn } from '../canvas/open-texts.js';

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
