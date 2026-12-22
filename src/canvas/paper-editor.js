// The one place that knows the shared paper editor, <bp-paper-canvas> (decision 0011): its script, its attributes, the
// parts and shortcuts of it a paragraph does without, and how to read it. The page names the script in
// <meta name="agility-paper-editor" content="<address>" data-integrity="<hash>">. With no such name, or while the
// script is missing, the canvas keeps its plain text box.
import { fieldIssue } from '../core/block-content.js';
import { cleanRuns, editorBlock, editorParagraphs } from '../model/editor-runs.js';
import { safeActionUrl } from '../model/page-url.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** @typedef {HTMLElement & { blocks: unknown[], focusSelection(): boolean, can(name: string): boolean, undo(): boolean,
 *   redo(): boolean, toggleMark(mark: string, args?: { href: string }): boolean,
 *   state(): { selection: { empty: boolean }, link: { href: string } | null },
 *   recoverySnapshot(): { blocks?: unknown[] } | null }} PaperBox */

const TAG = 'bp-paper-canvas', SURFACE = '.ProseMirror';
const VOCABULARY = JSON.stringify({
  styles: ['normal'], lists: [], marks: ['em'], annotations: [{ name: 'link' }], of: [],
});
// Words sit exactly where the paragraph's own do: src/chrome/layout.css drops the paragraphs' margins, and puts `--gap`
// between two of them, as between two blocks. So pasted paragraphs stay where they are when the box closes.
const LOOK = 'display:block;position:relative;z-index:1;cursor:text;--gap:var(--agility-gap,var(--agility-gap-m))';

/** @type {WeakMap<Document, 'loading' | 'ready' | 'failed'>} */
const states = new WeakMap();

/** 'none' when the page names no editor. @param {Document} doc */
export const paperState = (doc) => states.get(doc) ?? 'none';

/** Fetches the editor once the page has loaded and is idle, so it never delays the first paint.
 * @param {Document} doc */
export function loadPaperEditor(doc) {
  const named = /** @type {HTMLMetaElement | null} */ (doc.querySelector('meta[name="agility-paper-editor"]'));
  const win = /** @type {any} */ (doc.defaultView);
  if (!named?.content || !win || states.has(doc)) return;
  states.set(doc, 'loading');
  const fetchIt = () => {
    win.BP_PAPER_EDITOR_NO_INJECT = true; // The editor's own page styles stay out of Agility's page.
    const script = doc.createElement('script');
    script.src = named.content;
    if (named.dataset.integrity) script.integrity = named.dataset.integrity;
    script.onload = () => {
      states.set(doc, win.customElements.get(TAG) ? 'ready' : 'failed');
    };
    script.onerror = () => states.set(doc, 'failed');
    doc.head.append(script);
  };
  const idle = () => win.requestIdleCallback ? win.requestIdleCallback(fetchIt, { timeout: 2000 }) : fetchIt();
  if (doc.readyState === 'complete') idle();
  else win.addEventListener('load', idle, { once: true });
}

/** The addresses a paragraph was opened with. @type {WeakMap<PaperBox, Set<unknown>>} */ const stored = new WeakMap();

/** A pasted link follows the rule of a typed one (link-field.js), or its words are plain. One stored before that rule
 * stays. @param {PaperBox} box */
const paragraphs = (box) => (box.recoverySnapshot()?.blocks ?? []).flatMap((block) => editorParagraphs(block, (href) =>
  typeof href === 'string' && (stored.get(box)?.has(href) || !fieldIssue('href', href)) ? safeActionUrl(href) : ''));
export const surfaceOf = (/** @type {PaperBox} */ box) =>
  /** @type {HTMLElement | null} */ (box.querySelector(SURFACE));

/** Opens `words`, one list of runs for each paragraph, in `host`. Null, with `host` as it was, when the editor does
 * not show exactly these words, italics and links: then nothing of it may be saved.
 * @param {HTMLElement} host @param {Run[][]} words */
export function openPaper(host, words) {
  const before = [...host.childNodes];
  const box = /** @type {PaperBox} */ (host.ownerDocument.createElement(TAG));
  // Every aid of its own is off: what is typed is saved as typed, and only italic and links are here to use. The
  // @-menu has a switch apart. So does the box over a link, which the trial file does not know yet: until then
  // layout.css hides it, and nothing of its own opens an address.
  for (const part of ['helpers', 'mention-trigger', 'link-preview']) box.setAttribute(part, 'off');
  box.addEventListener('bp-canvas-open-link', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
  stored.set(box, new Set(words.flat().map((run) => run.href)));
  box.setAttribute('data-vocabulary', VOCABULARY);
  box.style.cssText = LOOK;
  try {
    box.blocks = words.map((runs, i) => editorBlock(`words-${i}`, runs));
    host.replaceChildren(box);
    const same = JSON.stringify(paragraphs(box).map(cleanRuns)) === JSON.stringify(words.map(cleanRuns));
    const surface = surfaceOf(box);
    if (same && surface) {
      surface.style.outline = 'none';
      return box;
    }
  } catch { /* An editor that cannot open these words leaves them on the page. */ }
  host.replaceChildren(...before);
  return null;
}

const PICTURE = 'To add a picture, press + Block and choose Image.';
/** Its advice, from its own pages, on what does not work in a paragraph here: dragging a picture in, and its menu.
 * @type {[RegExp, string | ((said: string) => string)][]} */
const ADVICE = [
  [/ Add it separately: drag .*$/, (said) => /\bimage\b/.test(said) ? ` ${PICTURE}` : ''],
  [/, or drag the image files into the editor separately\.$/, `. ${PICTURE}`],
  [/(Pictures cannot be placed in this field\.)$/, `$1 ${PICTURE}`],
  [/Copy text(?: to paste, or paste an image file without Shift| or an image file to paste)\.$/, 'Copy text to paste.'],
];

/** What the editor just said of a paste or a drop: why it added nothing, or what it left out. Its own note is hidden:
 * a selected block is clipped to its frame, and the note with it. @param {PaperBox} box */
export function takeNote(box) {
  const note = /** @type {HTMLElement | null} */ (box.querySelector('[data-bp-paste-notice]'));
  if (note) note.style.display = 'none';
  const said = note?.textContent ?? '';
  return ADVICE.reduce((text, [from, to]) => text.replace(from, typeof to === 'string' ? to : to(said)), said);
}

/** The words now in the box, saved or not. @param {PaperBox} box @returns {Run[][]} */
export const readPaper = (box) => paragraphs(box);

/** Every place a character can sit: text, and a line break that is one character long.
 * @param {Node} root @param {(node: Node, length: number) => boolean} at stops the walk when true */
function eachText(root, at) {
  for (const node of root.childNodes) {
    // A <br> with a class is the editor's own filler, not a character.
    const done = node.nodeType === 3 ? at(node, node.nodeValue?.length ?? 0) : node.nodeName !== 'BR'
      ? eachText(node, at) : !(/** @type {Element} */ (node).className) && at(node, 1);
    if (done) return true;
  }
  return false;
}

/** Selects from character `from` to `to`; past the end is the end. @param {PaperBox} box @param {number} from
 * @param {number} [to] */
export function placeCaret(box, from, to = from) {
  const surface = surfaceOf(box), selection = box.ownerDocument.getSelection?.();
  if (!surface || !selection) return;
  const find = (/** @type {number} */ left) => {
    /** @type {[Node, number]} */ let place = [surface.firstElementChild ?? surface, 0];
    eachText(surface, (node, length) => {
      const text = node.nodeType === 3, parent = /** @type {Node} */ (node.parentNode);
      const index = [...parent.childNodes].indexOf(/** @type {ChildNode} */ (node));
      place = text ? [node, Math.min(left, length)] : [parent, index + (left ? 1 : 0)];
      left -= length;
      return left <= 0;
    });
    return place;
  };
  selection.setBaseAndExtent(...find(from), ...find(to));
  heed(box);
}

/** Puts the caret after the selected words, so the next keystroke replaces none of them. @param {PaperBox} box */
export function caretAfter(box) {
  box.ownerDocument.getSelection?.()?.collapseToEnd();
  heed(box);
}

/** The editor hears of a moved caret only later, and may put its own old selection back first. This tells it now.
 * @param {PaperBox} box */
function heed({ ownerDocument: doc }) {
  doc.dispatchEvent(new (doc.defaultView?.Event ?? Event)('selectionchange'));
}

/** The character a press at `x`, `y` lands on in the words `host` shows, or null.
 * @param {HTMLElement} host @param {number} x @param {number} y */
export function pressedAt(host, x, y) {
  const doc = /** @type {any} */ (host.ownerDocument);
  const point = doc.caretPositionFromPoint?.(x, y), range = point ? null : doc.caretRangeFromPoint?.(x, y);
  const node = point?.offsetNode ?? range?.startContainer, offset = point?.offset ?? range?.startOffset;
  if (!node || !host.contains(node)) return null;
  const words = doc.createRange();
  words.setStart(host, 0);
  words.setEnd(node, offset);
  return words.toString().length;
}

/** The paragraph the caret is in, of how many, and the words on either side of the selection.
 * @param {PaperBox} box */
export function caretPlace(box) {
  const surface = surfaceOf(box), selection = box.ownerDocument.getSelection?.();
  if (!surface || !selection?.rangeCount) return null;
  const range = selection.getRangeAt(0), rows = [...surface.children];
  const index = rows.findIndex((row) => row.contains(range.startContainer));
  const end = rows.findIndex((row) => row.contains(range.endContainer));
  if (index < 0 || end < 0) return null;
  const before = range.cloneRange(), after = range.cloneRange();
  before.selectNodeContents(rows[index]);
  before.setEnd(range.startContainer, range.startOffset);
  after.selectNodeContents(rows[end]);
  after.setStart(range.endContainer, range.endOffset);
  return { index, count: rows.length, collapsed: range.collapsed, before: before.toString(), after: after.toString() };
}

const MOVES = ['Backspace', 'Delete', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'Enter', 'Control', 'Meta', 'Shift'];
/** Whether the editor may see a key. 'hide' leaves it to the browser: the editor binds keys for more than a paragraph
 * here can hold (other kinds of block, other marks). Those of its aids that are off pass it by, on to the page around
 * it. 'block' also stops the browser's own bold and underline. @param {KeyboardEvent} ev @param {boolean} apple
 * @returns {'pass' | 'hide' | 'block'} */
export function paperKey(ev, apple) {
  if (ev.key === 'Tab') return 'hide';
  if (!ev.metaKey && !ev.ctrlKey) return 'pass';
  // On a Mac, Control alone moves and deletes as in any other text.
  if (apple && ev.ctrlKey && !ev.metaKey) return ev.altKey || ev.shiftKey ? 'hide' : 'pass';
  if (ev.altKey) return 'hide';
  const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (MOVES.includes(key)) return 'pass';
  if (ev.shiftKey) return ['v', 'm', 'ArrowUp', 'ArrowDown'].includes(key) ? 'pass' : 'hide';
  if (key === 'b' || key === 'u') return 'block';
  return ['a', 'c', 'd', 'i', 'p', 'v', 'x'].includes(key) ? 'pass' : 'hide';
}
