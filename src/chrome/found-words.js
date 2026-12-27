// What the check found ("Page not checked yet", "2 problems on Web · Email: 3 differences from Web · Terminal: 1"),
// drawn in the page's one place for words while nothing more urgent is said there (said-place.js), so it moves no
// button. The summary itself (surface-parity.js) is read out only. A page with nothing written on it has nothing to
// check, and says nothing.
import { isBlankPage } from '../model/new-page.js';
import { listed } from './proof-headline.js';
import { hintFits } from './said-hang.js';
import { putSaid } from './said-place.js';

const DOT = ' · ', NOTHING = /^Clean| not checked$/, CLEAN = /^Clean on ([^,]+)$/;

/** The words, without what the summary itself hides. @param {HTMLElement} found */
const wordsOf = (found) => [...found.childNodes].map((node) =>
  /** @type {HTMLElement} */ (node).style?.display === 'none' ? '' : node.textContent).join('').trim();

/** In one line whole, or else its first part that found something, and that there is more where that is not clean.
 * Clean everywhere is said once. Never half a word.
 * @param {HTMLElement} node @param {string} text */
function whole(node, text) {
  node.textContent = text;
  if (node.closest('[data-slot=agility-said]:not([data-own])')) return inTheRow(node, text);
  node.style.lineHeight = node.style.overflowWrap = '';
  node.style.whiteSpace = 'nowrap';
  const parts = text.split(DOT);
  if (parts.length > 1 && node.scrollWidth > node.clientWidth) {
    const first = parts.find((part) => !NOTHING.test(part)) ?? parts[0], clean = parts.map((part) => CLEAN.exec(part));
    const more = parts.some((part, i) => part !== first && !clean[i]);
    node.textContent = more ? `${first}${DOT}more in Proof`
      : clean.every(Boolean) ? `Clean on ${listed(clean.map((found) => found?.[1] ?? ''))}` : first;
  }
  // At large text, where the place keeps two lines, these few words may take both.
  node.style.whiteSpace = '';
}

/** In the row at the top: in one line whole, or else its first part that found something, and that there is more. With
 * little room these stand in two lines, or that part alone does. Proof has all the words.
 * @param {HTMLElement} node @param {string} text */
function inTheRow(node, text) {
  const parts = text.split(DOT), first = parts.find((part) => !NOTHING.test(part)) ?? parts[0];
  const clean = parts.map((part) => CLEAN.exec(part)?.[1]);
  const few = parts.length < 2 ? '' : clean.every(Boolean) ? `Clean on ${listed(/** @type {string[]} */ (clean))}`
    : parts.some((part, i) => part !== first && !clean[i]) ? `${first}${DOT}more in Proof` : first;
  const ways = /** @type {[string, 1 | 2][]} */ ([[text, 1], [few, 1], [few.replace(DOT, '\n'), 2], [first, 1],
    [first, 2], [first.replace(/ from Web$/, ''), 2]]);
  for (const [words, lines] of ways) {
    if (!words) continue;
    node.textContent = words;
    if (hintFits(node, lines)) return;
  }
}

/** @param {{ doc: Document, editor: Element, found: HTMLElement, narrow?: () => boolean }} ctx `found`: the summary.
 * `narrow`: whether there is little room, where Check page alone says that the page isn't checked
 * @returns {() => void} for when `narrow` changes */
export function drawFound({ doc, editor, found, narrow = () => false }) {
  const line = doc.createElement('p');
  line.dataset.slot = 'agility-found';
  line.setAttribute('aria-hidden', 'true');
  line.style.cssText = 'margin:0;min-width:0;overflow:hidden;text-overflow:ellipsis;flex:1 1 0';
  putSaid(editor, [line], 'check');
  const words = () => {
    const text = wordsOf(found), { section } = /** @type {any} */ (editor);
    if (text !== 'Not checked yet') return text;
    return narrow() || (section && (!section.blocks.length || isBlankPage(section))) ? '' : 'Page not checked yet';
  };
  let last = '';
  const draw = () => {
    const text = words();
    if (text !== last) whole(line, last = text);
  };
  const { MutationObserver: Observer, ResizeObserver: Sized } = /** @type {any} */ (doc.defaultView ?? {});
  if (Observer) {
    const watch = new Observer(draw), canvas = editor.querySelector('[data-slot=agility-canvas]');
    watch.observe(found, { childList: true, characterData: true, subtree: true, attributes: true });
    // The first words on the page, and Reset, which takes them.
    if (canvas) watch.observe(canvas, { childList: true, subtree: true });
  }
  // Its room changes with the window, and it has none while something else is said there: what has none, fits.
  if (Sized) new Sized(() => whole(line, words())).observe(line);
  // The beginning is drawn once it stands in the page, where its width can be read.
  Promise.resolve().then(draw);
  return draw;
}
