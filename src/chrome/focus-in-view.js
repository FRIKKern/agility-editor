// At phone width with large text a dialog's panel scrolls inside itself, and the dialog focuses its first answer
// without scrolling to it: Cancel and its ring could sit below the panel's edge, out of sight. Each focus inside the
// dialog brings the focused control whole into the panel's view, and the window's, with room for its ring: the panel
// keeps the ring's 8 px clear of its edges as it scrolls.

/** @param {Element | null | undefined} node */
function bringIntoView(node) {
  node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

/** Keeps whatever takes focus inside `dialog` in view, also when it is focused before the panel settles.
 * @param {EventTarget & { ownerDocument: Document }} dialog */
export function keepFocusInView(dialog) {
  const panel = /** @type {HTMLElement | null | undefined} */ (
    /** @type {Partial<Element>} */ (dialog).querySelector?.('[data-slot="dialog-content"]'));
  if (panel) {
    // With 200 % text a phone's window holds little, and the question and both its answers are to be seen together.
    // BarkUI's room over and under the dialog grows with the text: 64 px, then 128. Here it is 64, and then 24. And its
    // title keeps room for a close button in the corner, also where there is none.
    const room = 'max(24px, 128px - var(--ui-spacing, 0.25rem) * 16)';
    Object.assign(panel.style, { scrollPaddingBlock: 'calc(var(--ui-spacing, 0.25rem) * 2)',
      insetBlockStart: room, maxHeight: `calc(100dvh - 2 * ${room})` });
    const title = /** @type {HTMLElement | null} */ (panel.querySelector('[data-slot="dialog-title"]'));
    if (title && !panel.querySelector('[data-dialog-corner]')) title.style.paddingInlineEnd = '0';
  }
  dialog.addEventListener('focusin', (event) => {
    const target = /** @type {Element} */ (event.target);
    bringIntoView(target);
    dialog.ownerDocument.defaultView?.requestAnimationFrame?.(() => {
      if (dialog.ownerDocument.activeElement === target) bringIntoView(target);
    });
  });
}

/** Focuses `node` and, a frame later, once a closing dialog has given the page its scroll back, brings it whole into
 * view: focus that goes back to its opener is never left above the window. @param {HTMLElement} node */
export function focusInView(node) {
  node.focus();
  const win = node.ownerDocument.defaultView;
  const settle = () => { if (node.ownerDocument.activeElement === node) bringIntoView(node); };
  if (win?.requestAnimationFrame) win.requestAnimationFrame(() => win.requestAnimationFrame(settle));
  else settle();
}
