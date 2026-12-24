// Where the line with the caret begins, in the window, with the 4 px that the page's scroll padding has for a ring
// (calm-bar.js). A textarea can't be asked, so its words are laid out once more, unseen, in a box like it.
const LIKE = ['font', 'letter-spacing', 'line-height', 'padding', 'border', 'box-sizing', 'text-align', 'text-wrap',
  'text-transform', 'direction', 'inline-size'];

/** @param {HTMLTextAreaElement} text @returns {number} */
export function caretLine(text) {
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
