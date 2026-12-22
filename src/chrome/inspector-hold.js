const HOLD = 'data-inspector-hold';

/** A press on a button in `node`, from a box there, applies after its click, as in a list (list-inspector.js). Applied
 * as the box is left, the canvas above could move the button from under the pointer (block-inspector-input.js).
 * @param {HTMLElement} node @param {() => unknown} submit */
export function holdPress(node, submit) {
  /** @type {Element | null} */ let held = null;
  const drop = () => { held?.removeAttribute(HOLD); held = null; };
  node.addEventListener('pointerdown', (event) => {
    drop();
    const at = node.ownerDocument.activeElement;
    if (!at?.matches('input, textarea') || !node.contains(at)) return;
    held = /** @type {Element} */ (event.target).closest('ui-button');
    held?.setAttribute(HOLD, '');
  }, true);
  node.addEventListener('click', () => {
    if (!held) return;
    drop();
    submit();
  });
}
