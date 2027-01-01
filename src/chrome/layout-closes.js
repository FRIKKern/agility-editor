// Layout under the page covers a part of it, so it opens at its top and goes again as it came: with Escape, which gives
// the focus back to where it was, and with a press on the page, which does what it would have done. It takes the form
// with it only where it opened the form. Beside the page it covers nothing, and stays. Numbers that are typed go into
// the page at a press. With Escape they are given up, and named (block-inspector-place.js). What can't go in stays in
// its field, and the bar leads to it (panel-line-said.js).

/** `press`: the author pressed the page, so the numbers go in once the press is over. `close`: they go in now, and
 * Layout closes. @typedef {{ press: () => void, close: () => void }} Numbers */
/** @type {WeakMap<Element, Numbers>} by the panel they are in */ const all = new WeakMap();
/** @param {Element} panel @param {Numbers} numbers */
export const holdNumbers = (panel, numbers) => { all.set(panel, numbers); };

const CANVAS = '[data-slot=agility-canvas]', BLOCK = '[data-slot=agility-block]';
/** Escape belongs to what is carried, or to a text. */
const BUSY = '[aria-grabbed=true], [data-slot=agility-ghost], [data-slot=agility-text]';

/** Call it after the panel follows its own keys.
 * @param {{ editor: Element, aside: Element, panel: Element, layout: HTMLElement | null,
 *   closeForm: () => void }} parts `layout` is its button */
export function mountLayoutCloses({ editor, aside, panel, layout, closeForm }) {
  const doc = editor.ownerDocument, win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const slot = /** @type {HTMLElement | null | undefined} */ (layout?.querySelector('[data-slot=button]'));
  const region = panel.querySelector(':scope > [data-slot=agility-place-disclosure]');
  if (!layout || !slot || !region) return;
  const expanded = () => slot.getAttribute('aria-expanded') === 'true';
  const covers = () => expanded() && aside.hasAttribute('data-line');
  /** Whether Layout opened the form. */ let own = false;
  /** Whether its button was pressed by key: the focus goes back there. Else the block has it. */ let byKey = false;
  /** Whether a press on the page is under way. */ let pressed = false;
  /** Whether Layout stood over one at the page's end: the next closes it. */ let waits = false;

  const close = () => {
    waits = false;
    if (!covers()) return;
    const at = /** @type {HTMLElement | null} */ (doc.activeElement);
    // What is hidden can't keep the focus, and the form stays open for a field that has it.
    if (at && panel.contains(at) && !layout.contains(at)) at.blur();
    all.get(panel)?.close();
    if (own) closeForm();
    own = false;
  };
  /** Whether the page stays where it is as the form goes. At its end it would move under the pointer. */
  const still = () => {
    const { scrollHeight } = doc.documentElement;
    return scrollHeight - win.innerHeight - win.scrollY >= aside.getBoundingClientRect().height;
  };
  const pressOver = () => {
    if (!own || waits || still()) close();
    else waits = true;
  };

  const inPage = (/** @type {EventTarget | null} */ target) =>
    Boolean(editor.querySelector(CANVAS)?.contains(/** @type {Node} */ (target)));
  win.addEventListener('pointerdown', ({ target }) => {
    pressed = covers() && inPage(target);
    if (layout.contains(/** @type {Node} */ (target))) byKey = false;
  }, true);
  // After the canvas knows of the press, so that the numbers can wait for the end of it.
  editor.addEventListener('pointerdown', () => { if (pressed) all.get(panel)?.press(); });
  // Once the click is through: it chooses the block, or opens the text.
  win.addEventListener('pointerup', () => { if (pressed) win.setTimeout(pressOver); pressed = false; }, true);
  win.addEventListener('pointercancel', () => { pressed = false; }, true); // the page is scrolled by finger
  win.addEventListener('click', ({ target, detail }) => {
    if (layout.contains(/** @type {Node} */ (target)) && !expanded()) {
      own = !aside.hasAttribute('data-open');
      waits = false;
    } else if (!detail && covers() && inPage(target)) win.setTimeout(close); // a press without a pointer
  }, true);
  win.addEventListener('keydown', (event) => {
    const { key, isComposing, keyCode } = event, target = /** @type {Element} */ (event.target);
    if ((key === 'Enter' || key === ' ') && layout.contains(target)) byKey = true;
    if (key !== 'Escape' || isComposing || keyCode === 229 || !covers()) return;
    // From the page itself, where the focus stays.
    if ((target === doc.body || target.matches?.(`${CANVAS}, ${BLOCK}`)) && !editor.querySelector(BUSY)) {
      win.setTimeout(close);
    }
  }, true);
  // In the panel Escape has gone back to the block by now, unless a field kept it to itself.
  panel.addEventListener('keydown', (event) => {
    if (/** @type {KeyboardEvent} */ (event).key !== 'Escape' || !event.defaultPrevented || !covers()
      || !doc.activeElement?.closest(BLOCK)) return;
    close();
    if (byKey) slot.focus({ preventScroll: true });
  });
  layout.addEventListener('click', () => {
    if (!expanded() && own) {
      own = false;
      closeForm();
    }
    if (!covers()) return;
    // At its top: nothing of what stands above it is left in sight, half cut.
    const gap = parseFloat(win.getComputedStyle(panel).rowGap) || 0;
    // With the numbers on one row there may be too little below them to scroll that far.
    const style = /** @type {HTMLElement} */ (panel).style;
    style.removeProperty('--layout-room');
    const top = aside.scrollTop + region.getBoundingClientRect().top
      - aside.getBoundingClientRect().top - aside.clientTop - gap;
    const short = top + aside.clientHeight - aside.scrollHeight;
    if (short > 0) style.setProperty('--layout-room', `${short}px`);
    aside.scrollTop = top;
  });
}
