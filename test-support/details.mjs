// The panel's form, opened from its line as an author does it, for tests about what is in the form.
export const DETAILS = '[data-slot=agility-line-actions] ui-button[aria-label=Details] [data-slot=button]';
/** Runs in the page, once a block is chosen: opens the form if it is closed. Beside the page it is always open. */
export const OPEN_DETAILS = `(() => {
  const button = document.querySelector('${DETAILS}');
  if (button?.checkVisibility() && button.getAttribute('aria-expanded') !== 'true') button.click();
  return true;
})()`;

/** Puts the caret in a field of the form, opened first.
 * @param {any} author text-owner-author.mjs @param {string} find */
export async function field(author, find) {
  await author.evaluate(OPEN_DETAILS);
  await author.field(find);
}

/** Presses Layout, which is in the form on a phone. @param {any} author text-owner-author.mjs */
export async function layout(author) {
  await author.evaluate(OPEN_DETAILS);
  await author.pressOn(`document.querySelector('[data-slot=agility-place-toggle] [data-slot=button]')`);
}
