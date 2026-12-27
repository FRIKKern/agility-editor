// The part of the window where the author sees the page they write on. A phone's keyboard makes what is seen smaller,
// and moves it. In an app where a part scrolls with the editor in it, or the editor scrolls by itself, what is outside
// that part is the app's own, as a header with Save. A part inside a web component whose shadow root is closed can't be
// found.

/** @typedef {{ top: number, bottom: number, left: number, right: number }} Box */

/** @param {Element | null} from the first that may scroll. An editor that only scrolls a wide canvas sideways is as
 * high as what is in it, and doesn't count.
 * @param {Window} win @returns {Box} empty where the bottom isn't under the top */
export function seenPart(from, win) {
  const doc = win.document, eye = win.visualViewport;
  const root = doc.documentElement, top = eye?.offsetTop ?? 0, left = eye?.offsetLeft ?? 0;
  const area = { top, left, bottom: top + (eye?.height ?? root.clientHeight),
    right: left + (eye?.width ?? root.clientWidth) };
  const above = (/** @type {Element} */ node) => node.assignedSlot ?? node.parentElement
    ?? /** @type {ShadowRoot} */ (node.getRootNode()).host ?? null;
  for (let node = from; node && node !== root; node = above(node)) {
    const { overflowY, position } = win.getComputedStyle(node);
    // Where the body has the page's own scrolling, the window does it, unless the root has a way of its own.
    const page = node === doc.body && win.getComputedStyle(root).overflowY === 'visible';
    if (!page && /auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight + 1) {
      const box = node.getBoundingClientRect(), high = box.top + node.clientTop, near = box.left + node.clientLeft;
      area.top = Math.max(area.top, high);
      area.left = Math.max(area.left, near);
      area.bottom = Math.min(area.bottom, high + node.clientHeight);
      area.right = Math.min(area.right, near + node.clientWidth);
    }
    if (position === 'fixed') break; // nothing outside it scrolls it
  }
  return area;
}

/** From where to where the words in `line` go (said-place.js). The line itself is wider. @param {Element} line */
export function wordsIn(line) {
  const all = [...line.children].flatMap((box) => [...box.children]).map((node) => node.getBoundingClientRect())
    .filter(({ width }) => width > 0);
  return { left: Math.min(...all.map(({ left }) => left)), right: Math.max(...all.map(({ right }) => right)) };
}

/** What is seen of the bar beside `hold`, the place for what it says: the boxes of all that is in it, as a wrapper can
 * have none of its own (`display: contents`), as View's. @param {Element} hold */
export function besideIn(hold) {
  return [...hold.parentElement?.querySelectorAll('*') ?? []].filter((node) => !hold.contains(node))
    .map((node) => node.getBoundingClientRect()).filter(({ width, height }) => width > 0 && height > 0);
}
