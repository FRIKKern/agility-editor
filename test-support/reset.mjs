// Reset asks before it removes an edited page. Browser tests that reset one press Reset and answer Reset.
export const CONFIRM_RESET = '#reset-dialog ui-dialog-close[value=reset] button';

/** Presses Reset with `click`, waits for its dialog, then presses the dialog's Reset. */
export async function resetPage(/** @type {(expression: string) => Promise<any>} */ evaluate,
  /** @type {(selector: string) => Promise<void>} */ click) {
  await click('#reset button');
  const open = "document.querySelector('#reset-dialog [data-slot=dialog-content]').hasAttribute('data-open')";
  for (let frame = 0; !(await evaluate(open)); frame++) {
    if (frame > 300) throw new Error('the Reset dialog did not open');
    await evaluate('new Promise((done) => requestAnimationFrame(done))');
  }
  await click(CONFIRM_RESET);
}
