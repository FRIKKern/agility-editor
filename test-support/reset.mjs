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

const PAINTED = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';

/** Presses `selector` in a dialog that has just opened. With large text on a phone the dialog has more than it has room
 * for, and scrolls inside itself: the button is brought into its view first, as an author would. Then it must be on
 * top where it is pressed: anything over it fails the test at once. Only the sandboxed email under a dialog can still
 * take a press the page itself gives the button, until Chrome catches up (see pointerClick in mail-frame.mjs): that
 * press is tried again.
 * @param {(expression: string) => Promise<any>} evaluate @param {(selector: string) => Promise<void>} click
 * @param {string} selector */
async function pressInDialog(evaluate, click, selector) {
  for (let attempt = 0; attempt < 30; attempt++) {
    await evaluate(PAINTED);
    const cover = await evaluate(`(() => {
      const button = document.querySelector('${selector}');
      button.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      const r = button.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      window.dialogPressed = false;
      button.addEventListener('pointerdown', () => { window.dialogPressed = true; }, { once: true });
      return button.contains(top) ? '' : top?.outerHTML.slice(0, 120) ?? 'nothing: it is out of the window';
    })()`);
    if (cover) throw new Error(`${selector} is covered by ${cover}`);
    await click(selector);
    if (await evaluate('window.dialogPressed')) return;
    const at = await evaluate('document.activeElement?.localName');
    if (at !== 'iframe') throw new Error(`The press on ${selector} went elsewhere; focus on ${at}`);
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

/** After a save conflict, presses Load the newer version with `click` and confirms. The page is then on its way. */
export async function askForNewer(/** @type {(expression: string) => Promise<any>} */ evaluate,
  /** @type {(selector: string) => Promise<void>} */ click) {
  await click('#load-newer [data-slot=button]');
  await frames(evaluate, "!!document.querySelector('ui-dialog-content:not([hidden])')", 'the Load dialog did not open');
  await pressInDialog(evaluate, click, 'ui-dialog-close[value=load] button');
}

/** The same, and waits until the page is there: Reset waits for Load while a conflict stands. */
export async function loadNewer(/** @type {(expression: string) => Promise<any>} */ evaluate,
  /** @type {(selector: string) => Promise<void>} */ click) {
  await askForNewer(evaluate, click);
  const loaded = "!document.querySelector('bp-agility').hasAttribute('draft-unsaved')";
  await frames(evaluate, loaded, 'the newer version did not load');
}
