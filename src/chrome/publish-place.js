// Where Publish request sits on the standalone page. After a clean check it sits right under the result that lets the
// page publish: Check page puts focus on that result, so Publish request is the next Tab stop, and it is drawn and read
// there too. Any other result puts it back beside Check page, where it says what it waits on. A blocked result keeps
// it in the header, so focus on the result is not one Tab from a button that can't be pressed.

/**
 * Moves the `agility-publish` group under a clean result, or back beside Check page. The page nav keeps its height
 * while the group is away, so the canvas under it never moves. A group with focus stays where it is.
 * @param {Document} doc @param {boolean} clean the result on show lets the page publish
 */
export function placePublish(doc, clean) {
  const group = /** @type {HTMLElement | null} */ (doc.querySelector('[data-slot=agility-publish]'));
  // Only once the header has put it beside Check page: the editor's own bar keeps it.
  if (!group || !('besideCheck' in group.dataset) || group.matches(':focus-within')) return;
  const status = doc.getElementById('proof-status');
  const check = doc.getElementById('check');
  const nav = /** @type {HTMLElement | null} */ (doc.querySelector('.top nav'));
  if (!status || !check || !nav) return;
  const away = status.nextElementSibling === group;
  if (clean && !away) {
    nav.style.minBlockSize = `${nav.getBoundingClientRect().height}px`;
    // A new window size lays the header out again, so the height held for the old one goes.
    doc.defaultView?.addEventListener('resize', () => { nav.style.minBlockSize = ''; }, { once: true });
    status.after(group);
    group.style.marginBlockStart = '0.75rem';
    // Tab scrolls it into view with room for its ring, as the result above it has.
    const button = /** @type {HTMLElement | null} */ (group.querySelector('[data-slot=button]'));
    if (button) button.style.scrollMarginBlock = '1rem';
  } else if (!clean && away) {
    check.after(group);
    group.style.marginBlockStart = '';
    nav.style.minBlockSize = '';
  }
}
