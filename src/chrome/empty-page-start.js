// The standalone page with no blocks: the canvas and the inspector say what to do. + Block can't add to an empty
// page (a new block needs one to follow: palette-mount.js), so the way on is Reset, which brings back the starting
// blocks. "Start again" under the canvas words is that Reset, and the canvas's one tab stop while it is empty. It
// waits while Reset does, and says why under it as Reset does in More: a reset refused while a save conflict stands
// holds both until Load (standalone-conflict.js), and a press then would do nothing.

import { EMPTY_PAGE, EMPTY_SLOT } from '../canvas/empty-page.js';
import { SEVERAL_HINT } from './block-inspector-markup.js';
import { createChromeButton } from './button.js';
import { namePanel } from './panel-name.js';

export const EMPTY_NEXT = 'Start again brings back the starting blocks.';
export const EMPTY_INSPECTOR = `${EMPTY_PAGE} Use Start again on the canvas to bring back the starting blocks.`;

/**
 * Adds Start again to each empty canvas the editor draws, and swaps the inspector's "Select a block" for the same
 * words while the page is empty. Once the starting blocks are back, focus that the redraw left on the whole canvas or
 * on nothing goes to the first block, so the author carries on where they pressed.
 * @param {Document} doc @param {import('./panel-name.js').Named & { focusBlock: (id: string) => boolean }} editor
 * @param {HTMLElement} panel the inspector's
 */
export function mountEmptyPage(doc, editor, panel) {
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const note = panel.querySelector('[data-slot=agility-block-empty]');
  const win = doc.defaultView;
  if (!canvas || !note || !win?.MutationObserver) return;
  const select = note.textContent;
  const reset = doc.getElementById('reset');
  let started = false;
  /** @type {ReturnType<typeof createChromeButton> | null} */ let start = null;
  const why = doc.createElement('small');
  why.id = 'start-again-held';
  why.style.cssText = 'display: block';
  // Reset's own reason (reset-held), shown while Reset waits; a Reset busy saving waits with no words.
  // Writes only what changed: the watch below can see these nodes, and an unchanged write would wake it again.
  const hold = () => {
    const held = doc.getElementById('reset-held');
    const said = held && !held.hidden ? held.textContent ?? '' : '';
    if (why.textContent !== said) why.textContent = said;
    if (why.hidden !== !said) why.hidden = !said;
    const off = Boolean(reset?.hasAttribute('disabled'));
    if (start && start.host.hasAttribute('disabled') !== off) start.setDisabled(off);
    if (said && !start?.slot.hasAttribute('aria-describedby')) start?.slot.setAttribute('aria-describedby', why.id);
    if (!said && start?.slot.hasAttribute('aria-describedby')) start.slot.removeAttribute('aria-describedby');
  };
  const words = (box = canvas.querySelector(`[data-slot=${EMPTY_SLOT}]`)) => {
    note.textContent = box ? EMPTY_INSPECTOR : editor.selected?.length > 1 ? SEVERAL_HINT : select;
  };
  editor.addEventListener('bp-agility:select', () => words());
  const name = namePanel(editor, panel);
  const fill = () => {
    const box = canvas.querySelector(`[data-slot=${EMPTY_SLOT}]`);
    words(box);
    name(); // Reset and a newer page tell of no choice
    if (box && !box.querySelector('ui-button')) {
      const next = doc.createElement('p');
      next.style.cssText = 'margin: 0';
      next.textContent = EMPTY_NEXT;
      start = createChromeButton(doc, 'Start again', () => {
        started = true;
        /** @type {HTMLElement | null} */ (doc.querySelector('#reset [data-slot=button]'))?.click();
      });
      // Held, it stays the canvas's tab stop, so the reason under it is read.
      start.host.setAttribute('focusable-when-disabled', '');
      box.append(next, start.host, why);
      hold();
    }
    const first = canvas.querySelector('[data-slot=agility-block]');
    if (!started || !first) return;
    started = false;
    // After Reset has said so above the canvas, which moves it down: the block is then lifted clear of the sheet
    // where it ends up.
    win.setTimeout(() => {
      const focused = doc.activeElement;
      if (focused && focused !== doc.body && focused !== canvas) return;
      editor.focusBlock(first.getAttribute('data-block-id') ?? '');
    });
  };
  new win.MutationObserver(fill).observe(canvas, { childList: true });
  // Reset and its reason (added beside it by standalone-conflict.js) share a parent in More.
  const more = reset?.parentElement;
  const watch = { subtree: true, childList: true, attributeFilter: ['disabled', 'hidden'] };
  if (more) new win.MutationObserver(hold).observe(more, watch);
  // Cancel in the Reset dialog leaves the page empty: nothing to hand focus on for.
  doc.getElementById('reset-dialog')?.addEventListener('openchange', (event) => {
    const { value, returnValue } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (value === false && returnValue !== 'reset') started = false;
  });
  fill();
}
