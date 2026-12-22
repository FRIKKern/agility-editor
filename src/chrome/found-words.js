// What the check found ("Not checked yet", "2 problems on Web · Email: 3 differences from Web · Terminal: 1"), drawn
// where there is room for it. The summary itself (surface-parity.js) is read out only. From 1000 px it is drawn beside
// Check page, in a place of one size, so a new result moves no button. Under that, in the bar's line of messages
// while nothing else is said there (said-place.js); alone there, "Not checked yet" needs its subject.
import { listed } from './proof-headline.js';
import { putSaid } from './said-place.js';

const CUT = 'margin:0;min-width:0;overflow:hidden;text-overflow:ellipsis;';
// As wide as the header's empty middle. The lines are broken by `lines`, each cut at its end if it must be:
// Proof has all the words.
const BESIDE = `${CUT}flex:1 1 0;min-width:76px;margin-inline-start:8px;font-size:0.8125rem;line-height:1.25;`
  + 'max-block-size:2.5em;text-align:end;white-space:pre';
const DOT = ' · ', NOTHING = /^Clean| not checked$/, CLEAN = /^Clean on ([^,]+)$/;

/** The words, without what the summary itself hides. @param {HTMLElement} found */
const wordsOf = (found) => [...found.childNodes].map((node) =>
  /** @type {HTMLElement} */ (node).style?.display === 'none' ? '' : node.textContent).join('').trim();

/** In two lines when one is too narrow, broken between two parts, with no dot left at the end of the first.
 * @param {HTMLElement} node @param {string} text */
function lines(node, text) {
  node.textContent = text;
  if (text.includes(DOT) && node.scrollWidth > node.clientWidth) node.textContent = text.replace(DOT, '\n');
}

/** In one line whole, or else its first part that found something, and that there is more where that is not clean.
 * Clean everywhere is said once. Never half a word.
 * @param {HTMLElement} node @param {string} text */
function whole(node, text) {
  node.textContent = text;
  node.style.whiteSpace = 'nowrap';
  const parts = text.split(DOT);
  if (parts.length > 1 && node.scrollWidth > node.clientWidth) {
    const first = parts.find((part) => !NOTHING.test(part)) ?? parts[0], clean = parts.map((part) => CLEAN.exec(part));
    const more = parts.some((part, i) => part !== first && !clean[i]);
    node.textContent = more ? `${first}${DOT}more in Proof`
      : clean.every(Boolean) ? `Clean on ${listed(clean.map((found) => found?.[1] ?? ''))}` : first;
  }
  // At large text, where the bar keeps two lines, these few words may take both.
  node.style.whiteSpace = '';
}

/** @param {{ doc: Document, editor: Element, found: HTMLElement, tight?: MediaQueryList }} ctx `tight`: the header has
 * no room for them @returns {HTMLElement} the words beside Check page */
export function drawFound({ doc, editor, found, tight }) {
  const [beside, line] = [0, 1].map(() => {
    const words = doc.createElement('p');
    words.dataset.slot = 'agility-found';
    words.setAttribute('aria-hidden', 'true');
    return words;
  });
  line.style.cssText = `${CUT}flex:1 1 0`;
  putSaid(editor, [line], 'check');
  let last = '';
  const draw = () => {
    const text = wordsOf(found), away = Boolean(tight?.matches), now = `${away} ${text}`;
    if (now === last) return;
    last = now;
    beside.style.cssText = BESIDE;
    if (away) beside.style.display = 'none';
    lines(beside, text);
    whole(line, below());
  };
  const below = () => {
    const text = tight?.matches ? wordsOf(found) : '';
    return text === 'Not checked yet' ? 'Page not checked yet' : text;
  };
  const Observer = doc.defaultView?.MutationObserver, Sized = doc.defaultView?.ResizeObserver;
  if (Observer) {
    new Observer(draw).observe(found, { childList: true, characterData: true, subtree: true, attributes: true });
  }
  tight?.addEventListener?.('change', draw);
  // Its place gets wider and narrower with the window.
  doc.defaultView?.addEventListener?.('resize', () => { if (!tight?.matches) lines(beside, wordsOf(found)); });
  // Nor has the line a width while something else is said there.
  if (Sized) new Sized(() => whole(line, below())).observe(line);
  // The beginning is drawn once it stands in the page, where its width can be read.
  Promise.resolve().then(draw);
  return beside;
}
