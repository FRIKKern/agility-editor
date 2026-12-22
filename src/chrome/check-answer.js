// Where the answer to Check page goes. The check takes seconds. An author who has done nothing since the press waits
// for it: focus goes to the result, which reads it. One who has scrolled, pressed or typed meanwhile is somewhere else
// on purpose: the page stays where it is, the result's own status region says it, and while the result is out of
// sight a button says it is there. Only pressing that moves the page.
import { BUTTON_WRAP, createChromeButton } from './button.js';

const ACTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
// Under the header and then at the window's top, by CSS alone: a line with no height that sticks, and the button over
// it. So it moves nothing as it comes and goes.
const LINE = 'position: sticky; inset-block-start: 3.25rem; block-size: 0; z-index: 2';
const OVER = 'position: absolute; inset-block-end: 0; inset-inline: 1rem; display: flex; justify-content: center;'
  + ' pointer-events: none';

/** @param {Document} doc @param {(write: () => void) => void} toResult writes the result and moves focus to it, in view
 * (standalone-proof.js) */
export function mountCheckAnswer(doc, toResult) {
  const win = /** @type {Window} */ (doc.defaultView);
  const status = /** @type {HTMLElement} */ (doc.getElementById('proof-status'));
  const check = doc.getElementById('check');
  let acted = false, y = 0;
  const act = (/** @type {Event} */ event) => { acted ||= !(/** @type {KeyboardEvent} */ (event).repeat); };
  for (const type of ACTS) win.addEventListener(type, act, { capture: true, passive: true });

  const line = doc.createElement('div'), over = doc.createElement('div');
  const ready = createChromeButton(doc, 'Show result', () => {
    toResult(() => {});
    line.hidden = true;
  });
  ready.setDisabled(false);
  ready.slot.title = 'The check is done';
  ready.slot.setAttribute('style', `${BUTTON_WRAP} pointer-events: auto; background-color: var(--ui-background)`);
  line.dataset.slot = 'agility-check-ready';
  line.setAttribute('style', LINE);
  over.setAttribute('style', OVER);
  line.hidden = true;
  over.append(ready.host);
  line.append(over);
  doc.querySelector('.top')?.after(line);

  const seen = () => {
    const { left, top } = status.getBoundingClientRect();
    return status.contains(doc.elementFromPoint(left + 8, Math.max(top, 0) + 8));
  };
  // It goes once the result is in sight, or is a result no more: a new check, or an edit.
  const settle = () => { line.hidden ||= status.getAttribute('tabindex') !== '0' || seen(); };
  win.addEventListener('scroll', () => { if (!line.hidden) settle(); }, { passive: true });
  if (win.document) new (/** @type {any} */ (win).MutationObserver)(settle).observe(status,
    { attributes: true, attributeFilter: ['tabindex'] });

  return {
    /** Check page was pressed. */
    start() { acted = false; y = win.scrollY; },
    /** The check has ended. @param {() => void} write puts the result in its place */
    show(write) {
      const at = doc.activeElement;
      if (!acted && win.scrollY === y && (!at || at === doc.body || check?.contains(at))) return toResult(write);
      write();
      if (!line.isConnected) return;
      line.hidden = false;
      settle();
    },
  };
}
