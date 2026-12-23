// Only plain words can go through the canvas text box. Rich content waits for the paper editor (decision 0009).
import { TAKEN } from './hands.js';
import { replaceWords } from './open-texts.js';
import { actionWords, isRichBody, isRichParagraph } from '../model/block-words.js';

/** @typedef {import('../model/types.js').Block} Block */
const plain = (/** @type {unknown} */ value) => value == null || typeof value === 'string';

export function textField(/** @type {Block | undefined} */ block) {
  if (isRichParagraph(block)) return null;
  if (block?.type === 'quote') return isRichBody(block) || typeof block.heading === 'string' ? null : 'quote';
  if (block?.type === 'action') return plain(actionWords(block)) ? 'label' : null;
  if (block?.type === 'figure' || block?.type === 'image') {
    return typeof block.heading !== 'string' && plain(block.caption ?? block.text) ? 'caption' : null;
  }
  const field = block?.type === 'heading' ? 'heading'
    : block?.type === 'paragraph' && typeof block.heading !== 'string' ? 'text' : null;
  return field && plain(block[field]) ? field : null;
}

/** Only the quote's paragraph is editable here. Its attribution stays in the footer.
 * @param {HTMLElement} node */
export function textHost(node) {
  const root = /** @type {HTMLElement | null} */ (node.firstElementChild);
  if (root?.localName === 'figure') {
    // With no caption, borrow the bottom of the picture until the first save.
    for (const part of root.childNodes) {
      if (/** @type {Element} */ (part).localName === 'figcaption') return /** @type {HTMLElement} */ (part);
    }
    return root;
  }
  if (root?.localName !== 'blockquote') return root;
  const body = root.firstElementChild;
  return body?.localName === 'p' ? /** @type {HTMLElement} */ (body) : null;
}

// Keep the original run in flow so the button's intrinsic width and wrapped lines stay fixed through typing.
// The box sits beside a link, never inside it. Its destination and the picture node stay in place.
/** @param {HTMLElement} host @param {HTMLTextAreaElement} box */
export function coverWords(host, box) {
  const shown = host.textContent, doc = host.ownerDocument;
  const missing = host.localName === 'figure';
  const action = host.dataset.slot === 'agility-action';
  const position = host.style.position;
  box.style.position = 'absolute';
  if (!missing) {
    const run = doc.createElement('span');
    run.style.visibility = 'hidden';
    run.textContent = shown;
    replaceWords(host, TAKEN, run);
  }
  if (action) {
    const win = doc.defaultView;
    const fit = () => {
      const css = win.getComputedStyle(host);
      // Computed sizes retain fractional pixels. Rounding down a fit-content width can wrap the final word.
      for (const key of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing',
        'textAlign', 'color', 'padding', 'boxSizing', 'width', 'height']) {
        box.style[key] = css[key];
      }
      box.style.left = host.offsetLeft + 'px';
      box.style.top = host.offsetTop + 'px';
    };
    host.parentElement.append(box);
    fit();
    const observer = win?.ResizeObserver && new win.ResizeObserver(fit);
    observer?.observe(host);
    return () => { observer?.disconnect(); host.textContent = shown; };
  }
  host.style.position = 'relative';
  box.style.insetInlineStart = '0';
  box.style.bottom = '0';
  if (missing || !shown?.trim()) {
    box.placeholder = 'Image caption';
    box.style.height = '1lh';
    box.style.background = 'var(--ui-background)';
    box.style.color = 'var(--ui-foreground)';
  } else {
    box.style.height = '100%';
    box.style.padding = 'inherit';
  }
  host.append(box);
  return () => {
    host.style.position = position;
    if (!missing) host.textContent = shown;
  };
}
