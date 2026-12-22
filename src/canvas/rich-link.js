// The link part of an open formatted paragraph (rich-text.js): it tells the panel's Link button whether there is
// anything to link, and opens the link field over the box. The box stays open behind the field.
import { caretAfter } from './paper-editor.js';

/** @typedef {import('./rich-text.js').LinkAsk} LinkAsk */
/** @typedef {import('./rich-text.js').OpenLink} OpenLink */

/** @param {import('./paper-editor.js').PaperBox} box @param {HTMLElement} surface where the words are
 * @param {{ ask?: (ask: LinkAsk) => OpenLink | null, hint: (box: HTMLElement, text?: string) => void,
 *   ready: () => boolean, address: (differs: boolean) => void, left: () => void }} edit `ready`: the box takes changes.
 *   `address` hears whether the field holds an address not yet taken, `left` that focus went elsewhere */
export function linkPart(box, surface, { ask, hint, ready, address, left }) {
  const doc = box.ownerDocument;
  /** @type {OpenLink | null} */ let field = null;
  /** Focus is on its way into the field. */ let opening = false;
  function open() {
    const { selection, link: at } = box.state(), here = doc.getSelection();
    if (field || !ready() || !here?.rangeCount) return;
    if (selection.empty && !at) { hint(surface, 'Select the words to link first.'); return; }
    const range = here.getRangeAt(0).cloneRange(), from = range.startContainer;
    const whole = selection.empty && (from.nodeType === 1 ? /** @type {Element} */ (from) : from.parentElement)
      ?.closest('a');
    if (whole) range.selectNodeContents(whole);
    opening = true;
    field = ask?.({
      box, range, href: at?.href ?? '',
      save: (href) => box.toggleMark('link', { href }),
      remove: () => { box.toggleMark('link'); },
      typed: address,
      closed(how) {
        field = null;
        address(false);
        if (how === 'left') { left(); return; }
        box.focusSelection();
        // The next keystroke goes after the linked words. After a cancel they are selected as they were.
        if (how === 'saved') caretAfter(box);
      },
    }) ?? null;
    opening = false;
  }
  return {
    open,
    /** The field while it is open. */ get field() { return field; },
    /** Whether focus is in the field, or on its way there. @param {Node | null} node */
    holds: (node) => opening || !!field?.contains(node),
    /** The panel's Link button follows this. @param {boolean} on whether the box is open */
    tell(on) {
      const { selection, link: at } = on ? box.state() : { selection: { empty: true }, link: null };
      box.dispatchEvent(new (doc.defaultView?.CustomEvent ?? CustomEvent)('agility-link-state', { bubbles: true,
        detail: { words: !selection.empty, href: at?.href ?? '', open } }));
    },
  };
}
