// The binding panel's one column follows the window, so a phone at 200 % text never scrolls aside: the fields narrow,
// and a button's words wrap inside it.
const WRAP = { boxSizing: 'border-box', maxWidth: '100%', height: 'auto', minHeight: 'var(--bark-button-height)',
  paddingBlock: 'var(--ui-spacing, 0.25rem)', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'start' };

/** @param {HTMLElement} panel */
export function narrow(panel) {
  const creation = /** @type {HTMLElement} */ (panel.querySelector('[data-slot=agility-field-creation]'));
  for (const grid of [panel, creation]) grid.style.gridTemplateColumns = 'minmax(0, 1fr)';
  for (const button of panel.querySelectorAll('[data-slot=button]')) {
    Object.assign(/** @type {HTMLElement} */ (button).style, WRAP);
  }
  // BarkUI's select is at least 12rem wide: 384 px at 200 % text.
  for (const trigger of panel.querySelectorAll('[data-slot=select-trigger]')) {
    /** @type {HTMLElement} */ (trigger).style.minInlineSize = '0';
  }
}
