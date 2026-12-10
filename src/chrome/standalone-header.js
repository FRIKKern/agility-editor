// The standalone page's header. Publishing is one pair, Check page then Publish request, and Reset waits in More so
// it never sits beside them. Undo and Redo stay in the editor's own bar, over the canvas they change. Layout only,
// inline, so index.html and layout.css keep their budgets; the look stays with BarkUI and the tokens.

// UI SDK draws a popover's trigger smaller than BarkUI's button: in the nav it takes the button's size and type, so
// "+ Block" and More sit level with Check page.
const TRIGGER = {
  height: 'calc(var(--ui-spacing)*9)', paddingInline: 'calc(var(--ui-spacing)*3.5)',
  gap: 'calc(var(--ui-spacing)*2)', fontSize: '0.875rem', lineHeight: '1',
};
// The summary lines start a row under the controls, whose empty break they pull back over, so the two stack as one
// paragraph.
const SUMMARY = { alignSelf: 'center', order: '1', margin: '-0.75rem 0 0' };
const LINES = '[data-slot=agility-surface-parity], [data-slot=agility-surface-status]';

/**
 * Lays out the page nav after its panels have joined it.
 * @param {{ doc: Document, editor: Element, nav: Element | null }} ctx
 */
export function mountHeader({ doc, editor, nav }) {
  if (!nav) return;
  const check = doc.getElementById('check');
  const publish = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-publish]'));
  // Publish request follows Check page, its reason under it at the pair's start.
  if (check && publish) {
    check.after(publish);
    publish.style.justifyItems = 'start';
  }
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (nav.querySelectorAll('ui-popover-trigger > button'))) {
    Object.assign(node.style, TRIGGER);
  }
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (nav.querySelectorAll(LINES))) {
    Object.assign(node.style, SUMMARY);
  }
}
