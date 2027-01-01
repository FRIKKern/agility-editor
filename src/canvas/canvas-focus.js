// Where focus is on the canvas, and where it goes: grid.js re-exports these, so callers keep one import.
import { COMPOSING } from './composing.js';
import { hasForm } from './open-form.js';

export { drawingWaits } from './composing.js';
export { endForm, fieldsWait, intoForm, pastFields, putForm } from './open-form.js';
export { keepRoom } from './picture-room.js';
export { pressOn } from './press-on.js';

/** Deepest activeElement in `node`'s root (walking open ShadowRoots), or null. */
export function deepActiveElement(/** @type {Node} */ node) {
  const root = /** @type {any} */ (node.getRootNode?.() ?? node.ownerDocument);
  let cur = root?.activeElement ?? node.ownerDocument?.activeElement ?? null;
  while (cur?.shadowRoot?.activeElement) cur = cur.shadowRoot.activeElement;
  return cur && cur.nodeType === 1 ? /** @type {Element} */ (cur) : null;
}

/** Whether `node` is the open text that stayed when the page was drawn, or the small line by its words, where an
 * address can be written. @param {Element} node @param {Element | null} text */
export const inText = (node, text) => !!text?.isConnected && node.isConnected
  && (node === text || !!node.closest('[data-slot="agility-format-line"]'));

/** Whether `ev` comes from inside a text, where keys are the text's own. @param {Event} ev */
export function isTextInput(ev) {
  return ev.composedPath().some((target) => {
    const node = /** @type {HTMLElement} */ (target);
    return ['bp-paper-editor', 'input', 'textarea'].includes(node.localName) || node.dataset?.slot === 'agility-text'
      || node.matches?.(':read-write');
  });
}

export function hasCanvasFocus(/** @type {HTMLElement | null} */ canvas) {
  return Boolean(canvas?.isConnected && canvas.contains(deepActiveElement(canvas)));
}

/** Whether the page may put the focus on the canvas, or somewhere else on it. A letter that is being composed would be
 * cut short. */
export function canFocusCanvas(/** @type {HTMLElement | null} */ canvas) {
  if (!canvas?.isConnected) return false;
  const cur = deepActiveElement(canvas), doc = canvas.ownerDocument;
  if (cur?.hasAttribute(COMPOSING)) return false;
  return !cur || cur === doc.body || cur === doc.documentElement || canvas.contains(cur);
}

/** @param {HTMLElement | null} canvas @param {EventTarget | null} target */
export function liveBlock(canvas, target) {
  const block = /** @type {HTMLElement | null} */ (/** @type {Element | null} */ (target)
    ?.closest?.('[data-slot="agility-block"]'));
  return block?.isConnected && canvas?.contains(block) ? block : null;
}

/** @param {HTMLElement} canvas @param {string} id @param {Element | null} previous */
export function selectionFocusTarget(canvas, id, previous) {
  const block = canvas.querySelector(`[data-block-id="${CSS.escape(id)}"]`);
  // The form is put back when the canvas is drawn: the caret goes on in it.
  if (previous && hasForm(canvas, previous) && block?.contains(previous)) return /** @type {HTMLElement} */ (previous);
  const width = previous?.matches('[data-resize="e"]') && previous.parentElement?.getAttribute('data-block-id') === id;
  return /** @type {HTMLElement | null} */ (width ? block?.querySelector('[data-resize="e"]') ?? block : block);
}
