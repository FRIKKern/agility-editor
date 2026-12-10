/** @typedef {HTMLElement & { checked?: boolean }} Checkbox */

/** A List inspector checkbox (Ordered, Completed) that reports its new state.
 * @param {Document} doc @param {string} label @param {() => void} changed @returns {Checkbox} */
export function listCheckbox(doc, label, changed) {
  const el = /** @type {Checkbox} */ (doc.createElement('ui-checkbox'));
  el.dataset.slot = 'checkbox';
  el.textContent = label;
  // UI SDK announces checkedchange before `checked` flips; change follows once it has. A remounted checkbox
  // starts from default-checked, so the state is kept there for a draft the author comes back to.
  el.addEventListener('checkedchange', changed);
  el.addEventListener('change', () => {
    if ('checked' in el) el.toggleAttribute('default-checked', Boolean(el.checked));
    changed();
  });
  return el;
}

/** @param {Checkbox} box @param {boolean} value */
export function check(box, value) {
  box.toggleAttribute('default-checked', value);
  if ('checked' in box) box.checked = value;
}

export const checked = (/** @type {Checkbox} */ box) => box.checked ?? box.hasAttribute('default-checked');
