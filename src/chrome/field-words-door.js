// From a filled block on the canvas to the box for its words: Enter, and a double-click.

/** @param {import('./binding-mount.js').Editor} editor @param {Document} doc
 * @param {(id: string | undefined) => boolean} filled whether the selected block is this one, and filled from a field
 * @param {(id: string) => boolean} focus goes to the box; false for a paragraph, which opens in place
 *   (paragraph-editor.js), and for words the box can't hold */
export function openWordsFromCanvas(editor, doc, filled, focus) {
  const request = (/** @type {CustomEvent} */ event) => {
    const id = event.detail?.id;
    if (!filled(id) || !focus(id)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // The canvas opens a text box where a block has words of its own and leaves a filled one be, so a double-click asks
  // here as Enter does there. A press captures the pointer, so the event can name the canvas: look under the pointer.
  const pressed = (/** @type {MouseEvent} */ event) => {
    const canvas = editor.querySelector('[data-slot=agility-canvas]'), view = /** @type {any} */ (doc.defaultView);
    const at = event.target === canvas ? doc.elementFromPoint?.(event.clientX, event.clientY) : event.target;
    if (event.defaultPrevented || !(at instanceof view.Element) || !canvas?.contains(/** @type {Element} */ (at))
      || /** @type {Element} */ (at).closest('[data-resize], textarea, input, ui-button')) return;
    const node = /** @type {HTMLElement | null} */ (/** @type {Element} */ (at).closest('[data-block-id]'));
    if (!node || !filled(node.dataset.blockId)) return;
    const ask = new view.CustomEvent('bp-agility:edit-block', { bubbles: true, cancelable: true,
      detail: { id: node.dataset.blockId, label: node.getAttribute('aria-label') ?? '' } });
    if (!node.dispatchEvent(ask)) event.preventDefault();
  };
  editor.addEventListener('bp-agility:edit-block', request, true);
  editor.addEventListener('dblclick', pressed);
  return () => {
    editor.removeEventListener('bp-agility:edit-block', request, true);
    editor.removeEventListener('dblclick', pressed);
  };
}
