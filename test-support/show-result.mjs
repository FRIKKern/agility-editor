/** Runs in the page, once a check has answered: goes to the result as an author does, by Show result in the header, or
 * straight to it where it stood in the window already. True once the focus is there. */
export const SHOW_RESULT = `(() => {
  const button = document.querySelector('#check [data-slot=button]'), result = document.getElementById('proof-status');
  if (button.textContent === 'Show result') button.click();
  else result.focus({ focusVisible: true });
  return document.activeElement === result;
})()`;
