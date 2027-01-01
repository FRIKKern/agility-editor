// Where the line with the caret begins, in the window, with the 4 px that the page's scroll padding has for a ring
// (calm-bar.js). A textarea can't be asked, so its words are laid out once more, unseen, in a box like it.
import { formatted } from '../canvas/formatted-box.js';

const LIKE = ['font', 'letter-spacing', 'line-height', 'padding', 'border', 'box-sizing', 'text-align', 'text-wrap',
  'text-transform', 'direction', 'inline-size'];

/** @param {HTMLTextAreaElement} text @returns {number} */
export function caretLine(text) {
  const seen = formatted(text)?.range(text.selectionEnd, text.selectionEnd).getClientRects?.()[0];
  if (seen) return seen.top - 4;
  const doc = text.ownerDocument, style = doc.defaultView?.getComputedStyle(text), at = text.selectionEnd;
  const box = doc.createElement('div'), mark = doc.createElement('span');
  for (const name of LIKE) box.style.setProperty(name, style?.getPropertyValue(name) ?? '');
  box.style.cssText += ';position:fixed;inset:0 auto auto 0;visibility:hidden;white-space:pre-wrap;'
    + 'overflow-wrap:break-word';
  mark.textContent = '\u2060'; // no place to break a line
  box.append(text.value.slice(0, at), mark, text.value.slice(at));
  doc.body.append(box);
  const down = mark.getBoundingClientRect().top - box.getBoundingClientRect().top;
  box.remove();
  return text.getBoundingClientRect().top - text.scrollTop + down - 4;
}

/** What not to cover of `on`, which has the focus: the line with the caret, or else all of it, unless it is higher than
 * `most`. `lines`: then a field of one line has the caret in its middle.
 * @param {Element} on @param {number} most in px @param {boolean} lines
 * @returns {import('./seen-part.js').Box | null} */
export function caretBox(on, most, lines) {
  const box = on.getBoundingClientRect(), { left, right } = box, text = on.localName === 'textarea' || !!formatted(on);
  if (!text && box.height <= most) return box;
  const style = on.ownerDocument.defaultView?.getComputedStyle(on);
  if (!style || !(text || (lines && on.localName === 'input'))) return null;
  const high = parseFloat(style.lineHeight) || 1.5 * parseFloat(style.fontSize);
  const top = text ? caretLine(/** @type {HTMLTextAreaElement} */ (on)) : (box.top + box.bottom - high) / 2 - 4;
  return { left, right, top, bottom: top + 8 + high };
}
