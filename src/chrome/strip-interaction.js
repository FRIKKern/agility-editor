// A read-only copy of a section, such as the viewport's copy stress preview, keeps appearance, words and semantics.
// Strip whatever makes an element reachable (a Tab stop, a link, editable text, drag, media controls, a handler) goes
// with it, even one the canvas only starts drawing later.
const KEPT = new Set(['class', 'style', 'role', 'dir', 'lang', 'id', 'title', 'hidden', 'alt', 'src', 'srcset',
  'sizes', 'width', 'height']);
const DROPPED = new Set(['data-arrangeable', 'aria-selected', 'aria-grabbed', 'aria-keyshortcuts']);
const kept = (/** @type {string} */ name) => !DROPPED.has(name)
  && (KEPT.has(name) || name.startsWith('data-') || name.startsWith('aria-'));
// Controls, frames and players are reachable by what they are, so each is replaced by its words (Chrome lets a video
// take focus even without controls); a details is unwrapped, as without its summary it would draw one to press.
const REPLACED = 'button, input, select, textarea, iframe, embed, object, audio, video';
const UNWRAPPED = 'details, summary';

/**
 * Leave a rendered copy nothing to act on: no Tab stops, links, controls, editable text, embedded frames, players,
 * resize handles, selection or grab cursor.
 * @param {HTMLElement} root
 */
export function stripInteraction(root) {
  for (const handle of root.querySelectorAll('[data-resize], [data-slot=agility-chosen]')) handle.remove();
  const doc = root.ownerDocument;
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('*'))) {
    if (node.matches(REPLACED)) {
      const words = doc.createElement('span');
      words.textContent = node.localName === 'input' ? /** @type {HTMLInputElement} */ (node).value : node.textContent;
      node.replaceWith(words);
    } else if (node.matches(UNWRAPPED)) {
      const words = doc.createElement('div');
      while (node.firstChild) words.append(node.firstChild);
      node.replaceWith(words);
    } else {
      for (const name of node.getAttributeNames()) if (!kept(name)) node.removeAttribute(name);
      if (node.hasAttribute('data-block-id')) node.style.cursor = 'auto';
    }
  }
}
