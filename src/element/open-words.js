// Words in a box that is still open: the canvas text box and the paragraph form. They aren't in the document yet, so
// a save doesn't take them, and nothing in the document tells that they are there.

const FORM = '[aria-label="Edit paragraph"][role=group]';
const BOX = '[data-slot=agility-text]';

/** Follows whether an open box under `root` holds a change, and calls `onChange` when that turns.
 * @param {Element} root @param {() => void} onChange */
export function openWords(root, onChange) {
  /** @type {WeakSet<Element>} */ const changed = new WeakSet();
  let open = false;
  /** @type {Node | undefined} */ let before;
  /** A box the canvas put back after it refused the words says so in its title.
   * @param {any} box */
  const holds = (box) => changed.has(box) || (box.title && box.value?.trim());
  const observer = new (root.ownerDocument.defaultView.MutationObserver)(tell);
  function tell() {
    const now = [...root.querySelectorAll(`${FORM}, ${BOX}`)].some(holds);
    if (now === open) return;
    open = now;
    if (now) observer.observe(root, { childList: true, subtree: true });
    else observer.disconnect();
    onChange();
  }
  /** @param {Event} event */
  const boxOf = (event) => /** @type {Element} */ (event.target).closest(`${FORM}, ${BOX}`);
  /** The form shows its words, with their marks, in the paragraph right before it. @param {Element | null} box */
  const shown = (box) => box?.matches(FORM) ? box.previousElementSibling : null;
  /** @param {Element} box */
  const mark = (box) => { changed.add(box); tell(); };
  const typed = (/** @type {Event} */ event) => { const box = boxOf(event); if (box) mark(box); };
  const pressing = (/** @type {Event} */ event) => { before = shown(boxOf(event))?.cloneNode(true); };
  // Italic and Apply link change the words' marks without any typing.
  const pressed = (/** @type {Event} */ event) => {
    const box = boxOf(event);
    if (before && box?.isConnected && !shown(box)?.isEqualNode(before)) mark(box);
  };
  root.addEventListener('input', typed, true);
  root.addEventListener('click', pressing, true);
  root.addEventListener('click', pressed);
  return { get changed() { return open; }, destroy() { observer.disconnect(); } };
}
