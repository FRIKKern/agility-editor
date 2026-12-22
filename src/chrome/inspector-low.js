// While a block is dragged, the panel under the page is out of the way (index.html). It stays low after the drop, so
// that the page doesn't jump under the blocks just moved, until the author does something else than move.

const BLOCK = '[data-slot=agility-block]';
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
    Object.assign(aside.style, { position: on ? 'static' : '', maxHeight: '' });
    if (on) {
      watch?.observe(aside, { subtree: true, childList: true, characterData: true,
        attributeFilter: ['aria-invalid', 'hidden'] });
      return;
    }
    watch?.disconnect();
    if (!still) reveal();
  };
  const watch = win.MutationObserver && new win.MutationObserver(() => { if (wrong()) set(false); });
  // The dashed box is there until the canvas hears of the release, so only a drag has it.
  win.addEventListener('pointerup', () => {
    dragged = Boolean(editor.querySelector('[data-slot=agility-ghost]'));
  }, true);
  editor.addEventListener('bp-agility:ops', () => {
    if (!dragged || wrong()) return;
    // Beside the canvas, in a wide window, it never lies over the page.
    const { position, bottom } = win.getComputedStyle(aside);
    if (position === 'sticky' && bottom !== 'auto') set(true);
  });
  // What was pressed is done first: another drag leaves the panel low, and nothing moves under the pointer.
  // A press in the page's head or the bar scrolls nothing: the button pressed stays under the pointer.
  win.addEventListener('pointerdown', ({ target }) => {
    const at = /** @type {Element} */ (target);
    pressed = true;
    elsewhere = !aside.contains(at) && !at.closest?.('[data-slot$=canvas]');
  }, true);
  for (const type of ['pointerup', 'pointercancel']) win.addEventListener(type, () => {
    if (pressed && !dragged) set(false, elsewhere);
    pressed = dragged = false;
  });
  win.addEventListener('keydown', (event) => { if (low && !moves(event)) set(false); }, true);
}
