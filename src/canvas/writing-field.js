// Only the plain, visible word slot can be replaced by a textarea. A structured body stays with its rich editor.
import { figureCaption, isRichBody, isRichParagraph, hasText } from '../model/block-words.js';

/** @typedef {import('../model/types.js').Block} Block */

/** @param {Block | undefined} block */
export function textField(block) {
  if (!block) return null;
  const { type, text, content, heading } = block;
  if (type === 'heading') return typeof (heading ?? text ?? content ?? '') === 'string' ? 'heading' : null;
  if (typeof heading === 'string') return null;
  if (type === 'figure') return figureCaption(block) === undefined ? null : 'caption';
  if (type === 'paragraph') return isRichParagraph(block) ? null : 'text';
  if (type === 'quote' || type === 'callout') return isRichBody(block) ? null : 'body';
  if (type !== 'pullquote' && type !== 'eyebrow' && type !== 'text') return null;
  const key = !hasText(text) && hasText(content) ? 'content' : 'text';
  return typeof (block[key] ?? '') === 'string' ? key : null;
}

/** The body alone, leaving a quote's attribution and a callout's title mounted.
 * @param {HTMLElement} node */
export function writingHost(node) {
  const root = /** @type {HTMLElement | null} */ (node.firstElementChild);
  if (root?.localName === 'figure') {
    for (const child of root.childNodes) {
      const el = /** @type {HTMLElement} */ (child);
      if (el.localName === 'figcaption') return el;
    }
    return null;
  }
  if (root?.localName !== 'blockquote' && root?.localName !== 'div') return root;
  for (const child of root.childNodes) {
    const line = /** @type {HTMLElement} */ (child);
    if (line.localName === 'p' && line.firstElementChild?.localName !== 'strong') return line;
  }
  return null;
}

/** Pointer authoring has its own target, separate from the grip used for arranging the block.
 * @param {HTMLElement} node @param {Block} block @param {boolean} placed */
export function markWriting(node, block, placed) {
  if (block.binding != null || !textField(block)) return;
  if (block.type === 'figure') {
    const caption = writingHost(node);
    if (caption) {
      caption.dataset.writing = '';
      caption.style.cursor = 'text';
    }
    return;
  }
  node.dataset.writing = '';
  node.style.cursor = 'text';
  if (!placed) return;
  const grip = node.ownerDocument.createElement('span');
  grip.dataset.grip = '';
  grip.dataset.move = '';
  grip.setAttribute('aria-hidden', 'true');
  grip.style.cssText = 'inset-inline-start:0;top:0;width:24px;height:24px;cursor:grab;'
    + 'background:none;border:0;z-index:2';
  const bars = node.ownerDocument.createElement('span');
  bars.style.cssText = 'position:absolute;inset:6px 12px 6px 4px;border-block:4px double currentColor';
  grip.append(bars);
  node.append(grip);
}

/** @param {HTMLElement} host @param {MouseEvent} ev */
export function clickedOffset(host, ev) {
  const doc = host.ownerDocument, { clientX: x, clientY: y } = ev;
  const caret = 'caretPositionFromPoint' in doc && typeof doc.caretPositionFromPoint === 'function'
    ? doc.caretPositionFromPoint(x, y) : null;
  if (caret && caret.offsetNode.parentNode === host) return caret.offset;
  const range = doc.caretRangeFromPoint?.(x, y);
  if (range?.startContainer.parentNode === host) return range.startOffset;
}
