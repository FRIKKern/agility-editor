/** @param {Event} ev */
export function isTextInput(ev) {
  return ev.composedPath().some((target) =>
    ['bp-paper-editor', 'input', 'textarea'].includes(/** @type {Element} */ (target).localName));
}

/** @param {KeyboardEvent} ev @param {{ undo: () => boolean, redo: () => boolean }} editor
 * @param {(ev: KeyboardEvent) => boolean} handleKey */
export function handleCanvasKey(ev, editor, handleKey) {
  if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    if (ev.shiftKey) editor.redo();
    else editor.undo();
    return;
  }
  const target = /** @type {Element} */ (ev.target);
  if (ev.key === ' ' && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey
    && target.closest?.('[data-resize]')) { ev.preventDefault(); return; }
  if (handleKey(ev)) ev.preventDefault();
}
