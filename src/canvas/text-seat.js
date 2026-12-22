// Where a text box stands: in the words of its block, or on a line of its own below them.
import { coverWords, textHost } from './text-host.js';

const LINE = 'agility-line';

/** The line for the next paragraph borrows the column of the one above until it has text. No block or place exists yet.
 * @param {HTMLElement} node @param {{ continuation?: boolean, field?: string }} edit
 * @returns null when the block has no words to stand in */
export function seatIn(node, { continuation, field }) {
  const find = (/** @type {HTMLElement} */ at) => {
    if (!continuation) return textHost(at);
    const line = at.ownerDocument.createElement('p');
    line.style.marginBlock = 'var(--agility-gap-m) 0';
    line.dataset.slot = LINE;
    return line;
  };
  let host = find(node), shown = host?.textContent ?? '';
  /** @type {(() => void) | undefined} */ let uncover;
  if (!host) return null;
  let fresh = true;
  return {
    get node() { return node; }, get host() { return /** @type {HTMLElement} */ (host); },
    get shown() { return shown; },
    /** Puts the box there. After a drawing it stands in another node of the same block.
     * @param {HTMLTextAreaElement} box @param {HTMLElement | null} [to] @returns {boolean} */
    put(box, to = node) {
      const next = to && (to === node ? host : find(to));
      if (!next) return false;
      uncover?.();
      if (next !== host) shown = next.textContent ?? '';
      node = to;
      host = next;
      uncover = field ? coverWords(host, box) : undefined;
      if (!uncover) host.replaceChildren(box);
      // The newest one stands right below the words. After a drawing they come back in the order they stood in.
      if (continuation) node.append(host, ...(fresh ? node.querySelectorAll(`[data-slot="${LINE}"]`) : []));
      fresh = false;
      return true;
    },
    /** An image or a button that the box covers shows its words again. */
    uncover() { uncover?.(); },
    /** Shows the block's own words again. */
    clear() {
      if (uncover) uncover();
      else if (continuation) host?.remove();
      else if (host) host.textContent = shown;
    },
  };
}
