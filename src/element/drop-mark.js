// The mark that shows where a dragged picture will land: a frame around the picture it replaces, a line where a new one
// comes, or only words beside the pointer that say why nothing will happen.

/** @typedef {{ does: 'replace' | 'after' | 'no', words: string, id?: string, at?: Element,
 *   line?: { left: number, right: number, bottom: number } | null }} Aim
 * `line`: where a new one comes, if not right under `at` */

const MARK = 'position:fixed;z-index:4;pointer-events:none;box-sizing:border-box;'
  + 'border:0 solid var(--ui-foreground)';
const LABEL = 'position:absolute;box-sizing:border-box;margin:0;max-inline-size:min(22rem,80vw);'
  + 'inline-size:max-content;font-size:0.875rem;padding:calc(var(--ui-spacing)*1.5) calc(var(--ui-spacing)*3);'
  + 'background-color:var(--ui-foreground);color:var(--ui-background);outline:3px solid var(--ui-background);';
const GAP = 4;
const pick = (/** @type {DOMRect} */ { left, top, right, bottom }) => ({ left, top, right, bottom });

/** @param {Document} doc */
export function dropMark(doc) {
  const win = /** @type {Window} */ (doc.defaultView);
  const frame = doc.createElement('div'), label = frame.appendChild(doc.createElement('p'));
  frame.dataset.slot = 'agility-drop-mark';
  frame.setAttribute('aria-hidden', 'true');
  return {
    hide() { frame.remove(); },
    /** @param {Aim} to @param {{ clientX: number, clientY: number }} pointer */
    show(to, { clientX, clientY }) {
      const under = to.at?.getBoundingClientRect(), box = under && { ...pick(under), ...to.line };
      const { innerWidth: wide, innerHeight: high } = win;
      // Kept inside the window, so a tall picture's frame is seen whole.
      const edge = (/** @type {number} */ value, /** @type {number} */ most) => Math.min(Math.max(value, GAP), most);
      let [left, top, right, bottom] = [clientX + 16, clientY + 16, 0, 0]; // words alone
      if (box && to.does !== 'no') {
        [left, right] = [edge(box.left, wide), edge(box.right, wide - GAP)];
        [top, bottom] = to.does === 'replace' ? [edge(box.top, high - 48), edge(box.bottom, high - GAP)]
          : [edge(box.bottom, high - 48), edge(box.bottom, high - 48) + 6];
      }
      // Its edge in the page's own colour keeps it apart from a chosen block's frame right beside it.
      frame.style.cssText = `${MARK};left:${left}px;top:${top}px;width:${Math.max(0, right - left)}px;`
        + `height:${Math.max(0, bottom - top)}px;outline:${to.does === 'no' ? 0 : '3px solid var(--ui-background)'};`
        + `border-width:${to.does === 'replace' ? '4px' : to.does === 'after' ? '6px 0 0' : 0}`;
      label.style.cssText = `${LABEL}left:0;top:0`;
      frame.dataset.does = to.does;
      if (label.textContent !== to.words) label.textContent = to.words;
      if (!frame.isConnected) doc.body.append(frame);
      // The words are placed by their own size: on the line in its middle, or beside the pointer, and never cut.
      const { offsetWidth: w, offsetHeight: h } = label;
      if (to.does === 'after') {
        label.style.left = `${Math.max(0, (right - left - w) / 2)}px`;
        label.style.top = `${Math.max(-h / 2 - 3, GAP - top - 6)}px`;
      } else if (to.does === 'no') {
        frame.style.left = `${edge(left, Math.max(GAP, wide - w - GAP))}px`;
        frame.style.top = `${edge(top, Math.max(GAP, high - h - GAP))}px`;
      }
    },
  };
}
