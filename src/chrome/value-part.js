// A BarkUI part's value: set it without a change event, and hear a value the person committed.

/** @typedef {HTMLElement & { value?: string | null }} ValuePart */

/** @param {ValuePart} part @param {string | null} value */
export function syncValue(part, value) {
  if (part.getAttribute('value') !== value) {
    if (value === null) part.removeAttribute('value');
    else part.setAttribute('value', value);
  }
  if ('value' in part && part.value !== value) part.value = value;
}

/** @param {ValuePart} part @param {(value: string) => void} change */
export function onCommittedValue(part, change) {
  part.addEventListener('valuechange', (event) => {
    if (event.target !== part) return;
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (typeof value !== 'string') return;
    // BarkUI emits valuechange before committing the value.
    queueMicrotask(() => {
      if (!event.defaultPrevented && part.value === value) change(value);
    });
  });
}
