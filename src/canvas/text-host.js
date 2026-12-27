// Only plain words can go through the canvas text box. Rich content waits for the paper editor (decision 0009).
import { storedWords } from '../model/word-keys.js';

/** @typedef {import('../model/types.js').Block} Block */
/** The one text of each block that is written on the canvas. */
const TEXTS = /** @type {Record<string, string>} */ ({
  __proto__: null, heading: 'heading', paragraph: 'text', quote: 'quote', action: 'label', figure: 'caption',
  image: 'caption',
});

/** The text of `block` that opens on the canvas; null when it has none, or its words aren't plain text. */
export function textField(/** @type {Block | undefined} */ block) {
  const field = block && TEXTS[block.type];
  if (!field) return null;
  // Any other block with a heading is drawn as one.
  if (field !== 'heading' && field !== 'label' && typeof block.heading === 'string') return null;
  return storedWords(block, field).words === null ? null : field;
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
    host.replaceChildren(run);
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
    // In the figure itself it would have the type of the page, not of a caption (../chrome/layout.css).
    if (missing) box.style.font = 'var(--cap, inherit)';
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
