// Which text of a block is written on the canvas: plain words, and a paragraph with bold, italic and links (decision
// 0018). Words with any other mark aren't opened, so nothing in them is flattened.
import { paragraphRuns } from '../model/paragraph-runs.js';
import { storedWords } from '../model/word-keys.js';
import { boxText } from '../ops/paragraph-edit.js';
export { putBelow } from './text-line.js';

/** @typedef {import('../model/types.js').Block} Block */
/** The one text of each block that is written on the canvas. */
const TEXTS = /** @type {Record<string, string>} */ ({
  __proto__: null, heading: 'heading', paragraph: 'text', quote: 'quote', action: 'label', figure: 'caption',
  image: 'caption',
});

/** The runs of a paragraph that is stored as a document, with the one sign for a line break a text box has. Undefined
 * for plain words, and for any that can't be written here.
 * @param {any} block @returns {import('../model/paragraph-runs.js').Run[] | undefined} */
export function storedRuns(block) {
  if (block?.type !== 'paragraph' || storedWords(block, 'text').words !== null) return undefined;
  return paragraphRuns(block.text ?? block.content)?.map((run, i, runs) =>
    ({ ...run, text: boxText(run.text, runs[i - 1]?.text) })).filter(({ text }) => text);
}
/** The words an open text of `block` starts with, with the line ends its box gives them; null when they can't be
 * written here. @param {Block} block @param {string} field @returns {string | null} */
export const openWords = (block, field) => storedWords(block, field).words?.replace(/\r\n?/g, '\n')
  ?? storedRuns(block)?.map(({ text }) => text).join('') ?? null;

/** The text of `block` that opens on the canvas; null when it has none, or its words can't be written there. */
export function textField(/** @type {Block | undefined} */ block) {
  const field = block && TEXTS[block.type];
  if (!field) return null;
  // Any other block with a heading is drawn as one.
  if (field !== 'heading' && field !== 'label' && typeof block.heading === 'string') return null;
  return openWords(block, field) === null ? null : field;
}

/** What `host` shows now, to put back once its text closes: also words with marks. @param {HTMLElement} host
 * @returns {() => void} */
export function whatShows(host) {
  const words = host.textContent, parts = host.childElementCount ? [...host.childNodes] : null;
  return () => { if (parts) host.replaceChildren(...parts); else host.textContent = words; };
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
