// What is pasted or dropped in a paragraph with marks: bold, italic and safe links come along, and everything else is
// plain words. The words are those a textarea would have got. The markup only says which of them had a mark, and is
// read in a document of its own, where no script runs and nothing is fetched.
import { joinRuns, sameMarks } from '../model/paragraph-runs.js';
import { safeActionUrl } from '../model/page-url.js';
import { boxText } from '../ops/paragraph-edit.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
const NOT_WORDS = /^(head|title|meta|link|style|script|noscript|template|iframe|object|svg|math|audio|video|select)$/;
const HEADING = /^h[1-6]$/, SPACES = /\s+/g;
const BLOCK = /^(article|blockquote|div|d[dlt]|figure|footer|h[1-6]|header|hr|li|ol|p|pre|section|table|tr|ul)$/;
const bare = (/** @type {string} */ text) => text.replace(SPACES, '');

/** The words in `node` with the marks they are shown with. Google Docs puts all it copies in a `b` that isn't bold, and
 * most programs say it with a style, so that goes before the element. A heading's own weight is no mark.
 * @param {Node} node @param {Run} marks @param {boolean} inHeading @param {Run[]} out @returns {Run[]} */
function pieces(node, marks, inHeading, out) {
  for (const part of node.childNodes) {
    if (part.nodeType === 3) {
      const text = /** @type {Text} */ (part).data;
      if (text) out.push({ ...marks, text });
    }
    if (part.nodeType !== 1) continue;
    const at = /** @type {HTMLElement} */ (part), tag = at.localName;
    if (NOT_WORDS.test(tag)) continue;
    if (tag === 'br') { out.push({ text: '\n' }); continue; }
    const { fontWeight: weight = '', fontStyle: style = '' } = at.style ?? {};
    const now = { ...marks }, heading = inHeading || HEADING.test(tag);
    if (weight && weight !== 'inherit') now.bold = /^bold/.test(weight) || Number(weight) >= 600 ? 'bold' : undefined;
    else if (tag === 'b' || tag === 'strong') now.bold = 'bold';
    if (heading) now.bold = undefined;
    if (style && style !== 'inherit') now.italic = /^(italic|oblique)/.test(style);
    else if (tag === 'i' || tag === 'em') now.italic = true;
    if (tag === 'a') now.href = safeActionUrl(at.getAttribute('href')) || undefined;
    const block = BLOCK.test(tag);
    if (block) out.push({ text: '\n' });
    pieces(at, now, heading, out);
    if (block) out.push({ text: '\n' });
  }
  return out;
}

/** The markup's own words, where nothing plain came with it. @param {Run[]} found */
function ownWords(found) {
  let last = '\n';
  const words = found.map(({ text, ...marks }) => {
    const line = text === '\n' ? text : text.replace(SPACES, ' ');
    const more = (last.endsWith('\n') && line === '\n') || (/\s$/.test(last) && line.startsWith(' '))
      ? line.slice(1) : line;
    last = more || last;
    return { ...marks, text: more };
  });
  const end = words.findLastIndex(({ text }) => text.trim());
  return words.slice(0, end + 1);
}

/** @param {string} html @param {string} plain the same words as plain text, if there are any
 * @param {typeof DOMParser} Parser @returns {{ runs: Run[], marked: boolean }} */
export function pastedRuns(html, plain, Parser) {
  const words = boxText(plain), body = html && new Parser().parseFromString(html, 'text/html').body;
  const found = body ? pieces(body, { text: '' }, false, []) : [];
  const isMarked = (/** @type {Run} */ run) => !!(run.bold || run.italic || run.href) && !!run.text.trim();
  const marked = found.some(isMarked);
  if (!words.trim()) return { runs: joinRuns(ownWords(found)), marked };
  if (!marked) return { runs: [{ text: words }], marked };
  /** Which piece each letter of the plain words came from, by letter without the spaces. @type {Run[]} */
  const from = [];
  const solid = bare(words), whole = solid === bare(found.map(({ text }) => text).join(''));
  let next = 0;
  for (const piece of found) {
    const text = bare(piece.text), at = text ? solid.indexOf(text, next) : -1;
    // A list's numbers, a picture's name: the two can differ. A short word found further on can be another one.
    if (at < 0 || (!whole && !isMarked(piece) && at > next && text.length < 4)) continue;
    for (let i = at; i < at + text.length; i++) from[i] = piece;
    next = at + text.length;
  }
  /** @type {Run[]} */ const runs = [];
  let i = 0;
  for (const text of words.match(/\s+|\S/g) ?? []) {
    const spaces = !text.trim(), [before, after] = [from[i - 1], from[i]];
    // A space has a mark when it stands inside it.
    const piece = spaces ? (before && after && sameMarks(before, after) ? before : undefined) : after;
    runs.push({ ...piece, text });
    if (!spaces) i++;
  }
  return { runs: joinRuns(runs), marked };
}
