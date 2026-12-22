// Reset asks before it removes an edited page. Browser tests that reset one open More, press Reset and answer Reset.
export const CONFIRM_RESET = '#reset-dialog ui-dialog-close[value=reset] button';
export const MORE = '#more ui-popover-trigger button';

/** Waits up to 300 frames for `condition`. @param {(expression: string) => Promise<any>} evaluate */
async function frames(evaluate, /** @type {string} */ condition, /** @type {string} */ message) {
  for (let frame = 0; !(await evaluate(condition)); frame++) {
    if (frame > 300) throw new Error(message);
    await evaluate('new Promise((done) => requestAnimationFrame(done))');
  }
}

/** Presses `selector` in a dialog that has just opened, until the press reaches it. For a frame or so Chrome can still
 * send a press to the sandboxed email frame the dialog covers (see pointerClick in mail-frame.mjs), which ignores it.
 * @param {(expression: string) => Promise<any>} evaluate @param {(selector: string) => Promise<void>} click
 * @param {string} selector */
async function pressInDialog(evaluate, click, selector) {
  await evaluate(`document.querySelector('${selector}').addEventListener('pointerdown',
    () => { window.dialogPressed = true; }, { once: true }), window.dialogPressed = false`);
  for (let attempt = 0; attempt < 30; attempt++) {
    await click(selector);
    if (await evaluate('window.dialogPressed')) { console.log('PRESS', selector, 'reached at try', attempt + 1); return; }
    console.log('MISS', selector, 'focus on', await evaluate('document.activeElement.outerHTML.slice(0, 90)'));
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))');
  }
  throw new Error(`No press reached ${selector}`);
}

/** Opens More with `click` and waits until its Reset can be pressed. */
export async function openMore(/** @type {(expression: string) => Promise<any>} */ evaluate,
  /** @type {(selector: string) => Promise<void>} */ click) {
  await click(MORE);
  await frames(evaluate, "document.querySelector('#reset button').getClientRects().length > 0", 'More did not open');
}

/** Presses Reset with `click`, waits for its dialog, then presses the dialog's Reset. */
export async function resetPage(/** @type {(expression: string) => Promise<any>} */ evaluate,
  /** @type {(selector: string) => Promise<void>} */ click) {
  await openMore(evaluate, click);
  await click('#reset button');
  const open = "document.querySelector('#reset-dialog [data-slot=dialog-content]').hasAttribute('data-open')";
  await frames(evaluate, open, 'the Reset dialog did not open');
  await pressInDialog(evaluate, click, CONFIRM_RESET);
}

/** After a save conflict, presses Load the newer version with `click`, confirms, and waits until the page has it:
 * Reset waits for Load while a conflict stands. */
export async function loadNewer(/** @type {(expression: string) => Promise<any>} */ evaluate,
  /** @type {(selector: string) => Promise<void>} */ click) {
  await click('#load-newer [data-slot=button]');
  await frames(evaluate, "!!document.querySelector('ui-dialog-content:not([hidden])')", 'the Load dialog did not open');
  await pressInDialog(evaluate, click, 'ui-dialog-close[value=load] button');
  const loaded = "!document.querySelector('bp-agility').hasAttribute('draft-unsaved')";
  await frames(evaluate, loaded, 'the newer version did not load');
}
