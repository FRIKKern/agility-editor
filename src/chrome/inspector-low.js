// While a block is dragged, an open form under the page goes down to the panel's one line (index.html). It stays down
// after the drop, so that the page doesn't jump under the blocks just moved, until the author does something else.

const BLOCK = '[data-slot=agility-block]';
/** The dashed box of a drag. */
export const GHOST = '[data-slot=agility-ghost]';
/** Told on the panel as it comes up again, so that it has its height before anything is drawn or scrolled. */
export const UP = 'agility:panel-up';
/** Whether a drag has it down: what is measured then is not the form's own. @param {Element} aside */
export const isDown = (aside) => aside.hasAttribute('data-low')
  || Boolean(aside.ownerDocument.querySelector(`main ${GHOST}`));
const QUIET = ['Alt', 'Shift', 'Control', 'Meta'];

/** Whether a key belongs to a move: Alt with an arrow, Space on a block, and what follows while it is lifted.
 * @param {KeyboardEvent} event */
function moves({ key, altKey, target }) {
  if (QUIET.includes(key) || (altKey && key.startsWith('Arrow'))) return true;
  const at = /** @type {Element} */ (target);
  return Boolean(at.matches?.(BLOCK)) && (key === ' ' || at.getAttribute('aria-grabbed') === 'true');
}

/** @param {Window & typeof globalThis} win @param {HTMLElement} editor @param {HTMLElement} aside
 * @param {() => void} reveal brings the chosen block clear of the panel */
export function keepLow(win, editor, aside, reveal) {
  let low = false, dragged = false, pressed = false, elsewhere = false;
  // A panel with something wrong in it is where the author must look.
  const wrong = () => [...aside.querySelectorAll('[aria-invalid=true], [role=alert]')].some((node) =>
    !node.closest('[hidden]') && (node.matches('[aria-invalid=true]') || node.textContent?.trim()));
  const set = (/** @type {boolean} */ on, still = false) => {
    if (on === low) return;
    low = on;
    aside.toggleAttribute('data-low', on);
    if (on) {
      watch?.observe(aside, { subtree: true, childList: true, characterData: true,
        attributeFilter: ['aria-invalid', 'hidden'] });
      return;
    }
    watch?.disconnect();
    aside.dispatchEvent(new win.Event(UP));
    if (!still) reveal();
  };
  const watch = win.MutationObserver && new win.MutationObserver(() => { if (wrong()) set(false); });
  // A drag that is given up, or that moves nothing, brings the form up again as its dashed box goes.
  if (win.MutationObserver) new win.MutationObserver((changes) => {
    const gone = changes.some(({ removedNodes }) => [...removedNodes].some((node) =>
      /** @type {Element} */ (node).matches?.(GHOST)));
    if (gone && !isDown(aside)) aside.dispatchEvent(new win.Event(UP));
  }).observe(editor, { subtree: true, childList: true });
  // The dashed box is there until the canvas hears of the release, so only a drag has it.
  win.addEventListener('pointerup', () => {
    dragged = Boolean(editor.querySelector(GHOST));
  }, true);
  editor.addEventListener('bp-agility:ops', () => {
    if (!dragged || wrong()) return;
    // Closed, or beside the canvas in a wide window, it has nowhere to go.
    if (aside.hasAttribute('data-open')) set(true);
  });
  // What was pressed is done first: another drag leaves the panel low, and nothing moves under the pointer.
  // A press in the page's head or the bar scrolls nothing: the button pressed stays under the pointer. So do words that
  // are pressed with a mouse. A press on the block's handle is about the block: that comes clear of the panel.
  win.addEventListener('pointerdown', ({ target, pointerType }) => {
    const at = /** @type {Element} */ (target);
    pressed = true;
    elsewhere = at.closest?.('[data-slot$=canvas]') ? pointerType === 'mouse' && !at.closest('[data-grip]')
      : !aside.contains(at);
  }, true);
  for (const type of ['pointerup', 'pointercancel']) win.addEventListener(type, () => {
    if (pressed && !dragged) set(false, elsewhere);
    pressed = dragged = false;
  });
  win.addEventListener('keydown', (event) => { if (low && !moves(event)) set(false); }, true);
}
