// The part of the window where the author sees the page they write on. A phone's keyboard makes what is seen smaller,
// and moves it. In an app where a part scrolls with the editor in it, what is outside that part is the app's own, as a
// header with Save.

/** @typedef {{ top: number, bottom: number, left: number, right: number }} Box */

/** @param {Element} from what is around it counts, not itself: the editor scrolls a wide canvas sideways
 * @returns {Box} empty where the bottom isn't under the top */
export function seenPart(from) {
  const doc = from.ownerDocument, win = /** @type {Window} */ (doc.defaultView), eye = win.visualViewport;
  const root = doc.documentElement, top = eye?.offsetTop ?? 0, left = eye?.offsetLeft ?? 0;
  const area = { top, left, bottom: top + (eye?.height ?? root.clientHeight),
    right: left + (eye?.width ?? root.clientWidth) };
  const above = (/** @type {Element} */ node) => node.parentElement
    ?? /** @type {ShadowRoot} */ (node.getRootNode()).host ?? null;
  for (let node = above(from); node && node !== root; node = above(node)) {
    const { overflowY, position } = win.getComputedStyle(node);
    // Where the body has the page's own scrolling, the window does it, unless the root has a way of its own.
    const page = node === doc.body && win.getComputedStyle(root).overflowY === 'visible';
    if (!page && /auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight) {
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
