// BarkUI enhances the slot with its accessible role, focus behavior and keyboard activation.

// A label that wraps inside its button, which grows down rather than out past its box at large text.
export const BUTTON_WRAP = 'box-sizing: border-box; max-width: 100%; height: auto;'
  + ' min-height: var(--bark-button-height); padding-block: var(--ui-spacing, 0.25rem); white-space: normal;'
  + ' overflow-wrap: anywhere; text-align: start;';

/**
 * @param {Document} doc
 * @param {string} label
 * @param {() => void} onPress
 * @param {boolean} [wrap] the label wraps inside the button
 */
export function createChromeButton(doc, label, onPress, wrap = false) {
  const host = doc.createElement('ui-button');
  host.setAttribute('aria-label', label);
  const slot = doc.createElement('span');
  slot.dataset.slot = 'button';
  slot.textContent = label;
  if (wrap) slot.setAttribute('style', BUTTON_WRAP);
  host.append(slot);

  /** @param {boolean} disabled */
  function setDisabled(disabled) {
    host.toggleAttribute('disabled', disabled);
    slot.toggleAttribute('data-disabled', disabled);
  }

  setDisabled(true);
  slot.addEventListener('click', () => {
    if (host.hasAttribute('disabled') || slot.hasAttribute('data-disabled')) return;
    onPress();
  });
  return { host, slot, setDisabled };
}
