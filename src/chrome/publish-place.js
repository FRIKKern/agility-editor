// Publish request in reach on the standalone page. It stays in the bar beside Check page, on every surface. Until
// window 53 a clean check moved it under the result instead, which put it 17–21 Tabs down on Email and Terminal and
// left an empty slot in the bar. Now a clean result carries a Publish request of its own, the next Tab stop after the
// result that Check page focuses: it presses the bar's. Any other result hides it, so focus on a blocked result is
// not one Tab from a button that can't be pressed.
import { createChromeButton } from './button.js';

const HERE = 'agility-publish-here';

/**
 * The result's Publish request, under the result: it presses the bar's and follows its state and reason.
 * @param {Document} doc @param {HTMLElement} bar the bar's own button @param {HTMLElement} status the result
 */
function publishHere(doc, bar, status) {
  const button = createChromeButton(doc, 'Publish request', () => bar.click());
  const here = doc.createElement('div');
  here.dataset.slot = HERE;
  here.style.marginBlockStart = '0.75rem';
  // Tab scrolls it into view with room for its ring, as the result above it has.
  button.slot.style.scrollMarginBlock = '1rem';
  here.append(button.host);
  const follow = () => {
    button.setDisabled(bar.hasAttribute('data-disabled'));
    for (const name of ['title', 'aria-describedby']) {
      const value = bar.getAttribute(name);
      if (value) button.slot.setAttribute(name, value);
      else button.slot.removeAttribute(name);
    }
  };
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(follow).observe(bar, { attributeFilter: ['data-disabled', 'title', 'aria-describedby'] });
  follow();
  status.after(here);
  return here;
}

/**
 * Shows the result's Publish request under a clean result, else hides it. Only once the header has put the bar's
 * beside Check page: the editor's own bar has no result to carry one.
 * @param {Document} doc @param {boolean} clean the result on show lets the page publish
 */
export function placePublish(doc, clean) {
  const group = /** @type {HTMLElement | null} */ (doc.querySelector('[data-slot=agility-publish]'));
  const bar = /** @type {HTMLElement | null} */ (group?.querySelector('[data-slot=button]') ?? null);
  const status = doc.getElementById('proof-status');
  if (!group || !('besideCheck' in group.dataset) || !bar || !status) return;
  let here = /** @type {HTMLElement | null} */ (doc.querySelector(`[data-slot=${HERE}]`));
  if (!here && !clean) return;
  here ??= publishHere(doc, bar, status);
  // Focus on it as it goes moves back to the result it belongs to.
  if (!clean && here.contains(doc.activeElement)) status.focus();
  here.hidden = !clean;
}
