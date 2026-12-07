// BarkUI enhances the slot with its accessible role, focus behavior and keyboard activation.

/**
 * @param {Document} doc
 * @param {string} label
 * @param {() => void} onPress
 */
export function createChromeButton(doc, label, onPress) {
  const host = doc.createElement('ui-button');
  host.setAttribute('aria-label', label);
  const slot = doc.createElement('span');
  slot.dataset.slot = 'button';
  slot.textContent = label;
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
