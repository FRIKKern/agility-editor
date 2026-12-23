// Where Undo reset is offered. Right after a Reset it stands in the bar, beside what Reset says. The next edit moves
// it to More, under Reset: in the bar it would be in the way of "Saving…". There it stays until the next Reset or
// Load, or until it is used. It never moves from under a press, and never from under focus.
import { askDialog, make, plainButton } from './ask-dialog.js';
import { focusInView } from './focus-in-view.js';

/** @param {Document} doc @param {{ press: () => void, moved: () => void, answered: (yes: boolean) => void }} hooks
 * `moved`: the bar's button has gone to More */
export function undoOffer(doc, { press, moved, answered }) {
  const byId = (/** @type {string} */ id) => doc.getElementById(id);
  const here = /** @type {HTMLElement} */ (byId('undo-reset')), reset = byId('reset');
  const there = make(doc, 'ui-button', { id: 'undo-reset-more', 'focusable-when-disabled': '',
    style: 'display: grid' }, plainButton(doc, 'Undo reset', { title: 'Bring back the page from before Reset' }));
  const row = make(doc, 'div', { style: 'margin-block-start: 0.5rem' }, there);
  const menu = () => /** @type {(HTMLElement & { open?: boolean }) | null} */ (reset?.closest?.('ui-popover') ?? null);
  const more = () => /** @type {HTMLElement | null | undefined} */ (
    menu()?.querySelector('ui-popover-trigger button'));
  const { dialog, ask } = askDialog(doc, 'Undo the reset?', 'Undo reset', 'undo', (value) => {
    // Back to where it was asked from, before what comes next moves it on.
    const from = here.hidden ? more() : /** @type {HTMLElement | null | undefined} */ (here.querySelector?.('button'));
    if (from) focusInView(from);
    answered(value === 'undo');
  });
  /** @type {'nowhere' | 'bar' | 'more'} */ let at = 'nowhere';
  let pressing = false;
  here.hidden = row.hidden = true;
  reset?.after(row);
  byId('reset-dialog')?.after(dialog);

  function settle() {
    if (at !== 'more' || row.hidden === false || pressing || here.contains(doc.activeElement)) return;
    here.hidden = true;
    row.hidden = false;
    moved();
  }
  here.addEventListener('pointerdown', () => {
    pressing = true;
    const over = () => {
      for (const type of ['pointerup', 'pointercancel']) doc.removeEventListener(type, over, true);
      // The click comes right after.
      setTimeout(() => { pressing = false; settle(); });
    };
    for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, over, true);
  });
  here.addEventListener('focusout', () => { setTimeout(settle); });
  here.addEventListener('action', press);
  there.addEventListener('action', () => {
    const open = menu();
    if (open) open.open = false;
    press();
  });

  return {
    /** In the bar: right after a Reset, and after an Undo reset that didn't work. */
    bar() {
      at = 'bar';
      here.hidden = false;
      row.hidden = true;
    },
    /** The page was changed. */
    edited() {
      if (at !== 'bar') return;
      at = 'more';
      settle();
    },
    /** It is used, or its page is gone. @returns {boolean} whether focus was on it, and has nowhere to be */
    end() {
      at = 'nowhere';
      const focused = Boolean(doc.activeElement && here.contains(doc.activeElement));
      here.hidden = row.hidden = true;
      if (focused) more()?.focus();
      return focused && !more();
    },
    lock(/** @type {boolean} */ locked) {
      for (const button of [here, there]) button.toggleAttribute('disabled', locked);
    },
    ask,
  };
}
