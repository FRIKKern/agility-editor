// The panel's form, opened from its line as an author does it, for tests about what is in the form.
export const DETAILS = '[data-slot=agility-line-actions] ui-button[aria-label=Details] [data-slot=button]';
/** Runs in the page, once a block is chosen: opens the form if it is closed. Beside the page it is always open. */
export const OPEN_DETAILS = `(() => {
  const button = document.querySelector('${DETAILS}');
  if (button?.checkVisibility() && button.getAttribute('aria-expanded') !== 'true') button.click();
  return true;
})()`;
