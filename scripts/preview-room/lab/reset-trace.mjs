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
  await click(CONFIRM_RESET);
}

/** After a save conflict, presses Load the newer version with `click`, confirms, and waits until the page has it:
 * Reset waits for Load while a conflict stands. */
export async function loadNewer(/** @type {(expression: string) => Promise<any>} */ evaluate,
  /** @type {(selector: string) => Promise<void>} */ click) {
  await evaluate(`(() => {
    const t0 = performance.now(), log = window.trace = [], at = () => Math.round(performance.now() - t0);
    const name = (n) => n?.closest?.('ui-dialog-close') ? 'close=' + n.closest('ui-dialog-close').getAttribute('value')
      : (n?.localName ?? 'window') + '.' + (n?.dataset?.slot ?? n?.id ?? '');
    for (const type of ['pointerdown', 'pointerup', 'click', 'blur', 'openchange']) {
      addEventListener(type, (e) => { log.push([at(), type, name(e.target), e.clientX ?? '', e.clientY ?? '']); }, true);
    }
    new MutationObserver((list) => { for (const m of list) log.push([at(), m.attributeName, name(m.target)]); })
      .observe(document.querySelector('#load-newer').parentElement.nextElementSibling,
        { subtree: true, attributes: true, attributeFilter: ['hidden', 'data-open', 'data-starting-style'] });
  })()`);
  await click('#load-newer [data-slot=button]');
  await frames(evaluate, "!!document.querySelector('ui-dialog-content:not([hidden])')", 'the Load dialog did not open');
  await click('ui-dialog-close[value=load] button');
  const loaded = "!document.querySelector('bp-agility').hasAttribute('draft-unsaved')";
  const state = `JSON.stringify({ trace, focus: document.activeElement.outerHTML.slice(0, 80),
    under: (() => { const r = document.querySelector('ui-dialog-close[value=load] button').getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      return [Math.round(x), Math.round(y), ...document.elementsFromPoint(x, y).map((n) => n.localName)].join(' '); })(),
    frame: (() => { const r = document.querySelector('#mail-preview iframe').getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom].map(Math.round); })() })`;
  try { await frames(evaluate, loaded, 'the newer version did not load'); console.log('TRACE pass', await evaluate(state)); }
  catch (error) {
    console.log('TRACE fail', await evaluate(state));
    await click('ui-dialog-close[value=load] button');
    await frames(evaluate, loaded, 'a second press did not load it either');
    console.log('TRACE a second press loaded it');
    throw error;
  }
}
