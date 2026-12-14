// The Proof note's Show buttons are one Tab stop, so Tab goes from the Proof result past the note in one press, on to
// Publish request: the stop is the Show focused last, else the first. Up and Down move between the Show buttons, Home
// and End go to the first and last, and each says so in aria-keyshortcuts. No group name: the note is part of the
// Proof result's description, where a name on it would be read in place of its words.
// BarkUI writes a button's tabindex when it draws it, so the stops are written again after it does.

const SHOWS = 'ui-button [data-slot=button]';
const KEYS = 'ArrowUp ArrowDown Home End';
/** Where each key moves focus from the Show at `at`, of `count`. @returns {Record<string, number>} */
const moves = (/** @type {number} */ at, /** @type {number} */ count) =>
  ({ ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: count - 1 });

/** @type {WeakMap<Element, () => void>} each roving note's writer of its stops */
const roving = new WeakMap();

/**
 * Makes the note's Show buttons one Tab stop, and writes their stops now and after every change to them.
 * @param {HTMLElement} note
 */
export function roveShows(note) {
  const known = roving.get(note);
  if (known) return known();
  const doc = note.ownerDocument;
  /** @type {Element | undefined} the Show that holds the Tab stop */
  let stop;
  const shows = () => /** @type {HTMLElement[]} */ ([...note.querySelectorAll(SHOWS)]);
  const write = () => {
    const all = shows();
    if (!stop || !all.includes(/** @type {HTMLElement} */ (stop))) stop = all[0];
    for (const show of all) {
      const index = show === stop ? '0' : '-1';
      if (show.getAttribute('tabindex') !== index) show.setAttribute('tabindex', index);
      const keys = all.length > 1 ? KEYS : null;
      if (show.getAttribute('aria-keyshortcuts') !== keys) {
        if (keys) show.setAttribute('aria-keyshortcuts', keys);
        else show.removeAttribute('aria-keyshortcuts');
      }
    }
  };
  roving.set(note, write);
  note.addEventListener('focusin', ({ target }) => {
    if (!(target instanceof doc.defaultView.Element) || !target.matches(SHOWS)) return;
    stop = target;
    write();
  });
  note.addEventListener('keydown', (event) => {
    const all = shows();
    const at = all.indexOf(/** @type {HTMLElement} */ (event.target));
    if (at < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const to = moves(at, all.length)[event.key];
    if (to === undefined) return;
    event.preventDefault();
    all[Math.max(0, Math.min(to, all.length - 1))].focus(/** @type {FocusOptions} */ ({ focusVisible: true }));
  });
  new doc.defaultView.MutationObserver(write)
    .observe(note, { subtree: true, childList: true, attributes: true, attributeFilter: ['tabindex'] });
  write();
}
