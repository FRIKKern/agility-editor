// What an edited paragraph is stored as (decision 0011): the author's change, and everything else as it was. A stored
// paragraph can hold keys Agility doesn't know, on the document, its paragraph, a piece of text or a mark. The editor
// never sees them, so each piece of text finds its way back by its characters: one the author left alone is stored as
// it was, and one that was changed keeps its other keys.
import { copyOwn, ownList, ownRecord } from './own-data.js';
import { portableParagraph } from './paragraph-runs.js';

/** @typedef {import('./paragraph-runs.js').Run} Run */
/** @typedef {{ raw: Record<string, any>, italic: boolean, href: string, text: string }} Piece a stored piece of text */
/** `piece` is the stored one it came from, or -1; `from` is its place in the stored text, or -1.
 * @typedef {{ at: string, italic: boolean, href: string, piece: number, from: number, row: number }} Char */
/** @typedef {{ raw: Record<string, any>, whole: boolean, look: Char }} Part one to be stored, `whole` when untouched */

/** Keys that name one thing, so only the first part of a divided piece has them. */ const NAMES = ['id', '_key'];
/** Above this two texts are matched piece by piece, not character by character. */ const CELLS = 4e6;

/** @typedef {(a: { italic: boolean, href: string }, b: { italic: boolean, href: string }) => boolean} Same */
/** @type {Same} */ const alike = (a, b) => a.italic === b.italic && a.href === b.href;

/** A stored document's one paragraph and its pieces. The caller knows it reads as runs. @param {any} doc */
function read(doc) {
  const inner = ownRecord(ownList(ownRecord(doc).blocks).items[0]);
  const items = inner.type === 'text' ? [{ type: 'text', text: inner.text }] : ownList(inner.content).items;
  return { inner, pieces: items.map((item) => {
    const raw = /** @type {any} */ (copyOwn(item)), links = marksOf(raw).filter((mark) => mark.type === 'link');
    return /** @type {Piece} */ ({ raw, text: raw.text, italic: marksOf(raw).some((mark) => mark.type === 'italic'),
      href: links.at(-1)?.href ?? '' });
  }) };
}
const marksOf = (/** @type {any} */ raw) => /** @type {any[]} */ (raw.marks ?? []);

/** @param {{ text: string, italic?: boolean, href?: string }} run @param {number} row @returns {Char[]} */
const charsOf = ({ text, italic, href }, row, piece = -1) =>
  Array.from(text, (at) => ({ at, italic: !!italic, href: href ?? '', piece, from: -1, row }));

/** Pairs characters of `now` with the same ones of `was`, in order, as many as can be, inside the given ranges.
 * @param {Char[]} was @param {number} a @param {number} aEnd @param {Char[]} now @param {number} b
 * @param {number} bEnd @param {Same} same */
function pair(was, a, aEnd, now, b, bEnd, same) {
  const equal = (/** @type {number} */ i, /** @type {number} */ j) => was[i].at === now[j].at && same(was[i], now[j]);
  const take = (/** @type {number} */ i, /** @type {number} */ j) => { now[j].from = i; now[j].piece = was[i].piece; };
  while (a < aEnd && b < bEnd && equal(a, b)) take(a++, b++);
  while (a < aEnd && b < bEnd && equal(aEnd - 1, bEnd - 1)) take(--aEnd, --bEnd);
  const tall = aEnd - a + 1, wide = bEnd - b + 1;
  if (tall * wide > CELLS) {
    for (let i = a, end = a; i < aEnd; i = end) {
      while (end < aEnd && was[end].piece === was[i].piece) end++;
      for (let j = b; j + end - i <= bEnd; j++) {
        let n = 0;
        while (n < end - i && equal(i + n, j + n)) n++;
        if (n < end - i) continue;
        while (n--) take(i + n, j + n);
        b = j + end - i;
        break;
      }
    }
    return;
  }
  const most = new Uint16Array(tall * wide), cell = (/** @type {number} */ i, /** @type {number} */ j) => i * wide + j;
  for (let i = tall - 2; i >= 0; i--) for (let j = wide - 2; j >= 0; j--) {
    most[cell(i, j)] = equal(a + i, b + j) ? most[cell(i + 1, j + 1)] + 1
      : Math.max(most[cell(i + 1, j)], most[cell(i, j + 1)]);
  }
  for (let i = 0, j = 0; i < tall - 1 && j < wide - 1;) {
    if (equal(a + i, b + j)) take(a + i++, b + j++);
    else if (most[cell(i + 1, j)] >= most[cell(i, j + 1)]) i++;
    else j++;
  }
}

/** Finds the stored piece of every character now in the paragraph. New words join the piece they were written in or
 * over, when they look the same. @param {Piece[]} pieces @param {Char[]} was @param {Char[]} now */
function trace(pieces, was, now) {
  pair(was, 0, was.length, now, 0, now.length, alike);
  for (let j = 0, end = 0; j < now.length; j = end + 1) {
    for (end = j; end < now.length && now[end].from < 0;) end++;
    // The same characters in between, formatted in another way.
    if (end > j) pair(was, j ? now[j - 1].from + 1 : 0, now[end]?.from ?? was.length, now, j, end, () => true);
  }
  for (let j = 0, end = 0; j < now.length; j = end + 1) {
    for (end = j; end < now.length && now[end].from < 0;) end++;
    if (end === j) continue;
    const left = j ? now[j - 1].from : -1, right = now[end]?.from ?? was.length;
    // The pieces the new words were written in or over. Beside a whole piece they are a piece of their own.
    const open = [...new Set(was.slice(left + 1, right).map((char) => char.piece))];
    if (!open.length && was[left]?.piece === was[right]?.piece) open.push(was[left]?.piece ?? -1);
    let next = 0;
    for (let k = j; k < end; k++) {
      const at = open.findIndex((piece, i) => i >= next && pieces[piece] && alike(pieces[piece], now[k]));
      if (at >= 0) now[k].piece = open[next = at];
    }
  }
}

/** A stored piece with new words or another look. @param {Piece} piece @param {string} text @param {Char} look
 * @param {boolean} first */
function revised({ raw, italic, href }, text, look, first) {
  const next = { ...raw, text };
  if (!first) for (const name of NAMES) delete next[name];
  let marks = marksOf(raw).filter((mark) => mark.type === 'italic' ? look.italic : look.href);
  if (look.href && look.href !== href) {
    const at = marks.map((mark) => mark.type).lastIndexOf('link');
    marks = at < 0 ? [...marks, { type: 'link', href: look.href }]
      : marks.map((mark, i) => i === at ? { ...mark, href: look.href } : mark);
  }
  if (look.italic && !italic) marks = [{ type: 'italic' }, ...marks];
  return raw.marks || marks.length ? { ...next, marks } : next;
}

const only = (/** @type {object} */ value, /** @type {string[]} */ keys) =>
  Object.keys(value).every((key) => keys.includes(key));
/** Whether a piece holds nothing but what Agility itself writes. @param {any} raw */
const bare = (raw) => only(raw, ['type', 'text', 'marks'])
  && marksOf(raw).every((mark) => only(mark, mark.type === 'link' ? ['type', 'href'] : ['type']))
  && new Set(marksOf(raw).map((mark) => mark.type)).size === marksOf(raw).length;

/** The pieces each paragraph now holds. @param {Piece[]} pieces @param {Run[][]} rows
 * @param {boolean} [trimmed] the space around the words was dropped from the rows @returns {Part[][]} */
function parts(pieces, rows, trimmed = false) {
  const was = pieces.flatMap((piece, i) => charsOf(piece, 0, i)), stored = pieces.map(({ text }) => text).join('');
  was.forEach((char, i) => { char.from = i; });
  const words = rows.map((runs, row) => runs.flatMap((run) => charsOf(run, row)));
  // What was stored around the words stays.
  if (trimmed && stored.trim()) {
    const fresh = (/** @type {Char[]} */ chars, /** @type {number} */ row) =>
      chars.map((char) => ({ ...char, piece: -1, from: -1, row }));
    words[0]?.unshift(...fresh(was.slice(0, stored.length - stored.trimStart().length), 0));
    const tail = stored.length - stored.trimEnd().length;
    if (tail) words.at(-1)?.push(...fresh(was.slice(-tail), rows.length - 1));
  }
  const now = words.flat();
  trace(pieces, was, now);
  /** @type {Part[][]} */ const out = rows.map(() => []);
  const seen = new Set();
  let empty = 0; // Pieces without words stay where they were.
  const blanks = (/** @type {number} */ until, /** @type {Part[]} */ row) => {
    for (; empty < until; empty++) {
      const { raw, text, italic, href } = pieces[empty];
      if (!text) row.push({ raw, whole: true, look: { ...charsOf({ text: ' ', italic, href }, 0)[0] } });
    }
  };
  for (let j = 0, end = 0; j < now.length; j = end) {
    const look = now[j], row = out[look.row], last = row.at(-1), piece = pieces[look.piece];
    const goes = (/** @type {Char} */ char) => char.row === look.row && char.piece === look.piece && alike(char, look);
    while (end < now.length && goes(now[end])) end++;
    const text = now.slice(j, end).map(({ at }) => at).join(''), first = !seen.has(look.piece);
    if (piece) blanks(look.piece, row);
    seen.add(look.piece);
    const whole = !!piece && first && text === piece.text && alike(piece, look);
    const raw = whole ? piece.raw : piece ? revised(piece, text, look, first)
      : portableParagraph([{ text, ...(look.italic && { italic: true }), ...(look.href && { href: look.href }) }])
        .blocks[0].content[0];
    if (last && !(whole && last.whole) && alike(last.look, look) && bare(last.raw) && bare(raw)) {
      last.raw = { ...last.raw, text: last.raw.text + text };
      last.whole = false;
    } else row.push({ raw, whole, look });
  }
  if (out.length) blanks(pieces.length, out[out.length - 1]);
  return out;
}

const plain = (/** @type {Part[]} */ row) => row.every(({ raw, look }) => bare(raw)
  && (!raw.text || (!look.italic && !look.href)));

/** A stored paragraph document with these runs in it. @param {any} doc @param {Run[]} runs */
export function keptParagraph(doc, runs) {
  const { inner, pieces } = read(doc);
  return { ...copyOwn(doc), blocks: [filled(inner, parts(pieces, [runs])[0])] };
}

/** @param {any} inner @param {Part[]} row */
function filled(inner, row) {
  const next = /** @type {any} */ (copyOwn(inner));
  if (next.type === 'text' && plain(row)) return { ...next, text: row.map(({ raw }) => raw.text).join('') };
  if (next.type === 'text') delete next.text;
  return { ...next, type: 'paragraph', content: row.map(({ raw }) => raw) };
}

/** What a block's paragraph and the new ones after it hold: a plain string where nothing is formatted and nothing else
 * is stored there, else a paragraph document. @param {any} block @param {Run[][]} rows the paragraphs, spaces trimmed
 * @returns {Record<string, any>[]} */
export function keptBodies(block, rows) {
  const { text, content } = ownRecord(block), doc = typeof text === 'object' && text ? text : content;
  const { inner, pieces } = doc && typeof doc === 'object' ? read(doc) : { inner: null, pieces: [] };
  return parts(pieces, rows, true).map((row, i) => {
    const old = !i && inner;
    const words = plain(row) && (!old || (only(doc, ['blocks'])
      && only(inner, inner.type === 'text' ? ['type', 'text'] : ['type', 'content'])));
    const body = words ? { text: row.map(({ raw }) => raw.text).join('') }
      : { [old && doc === text ? 'text' : 'content']: old ? { ...copyOwn(doc), blocks: [filled(inner, row)] }
        : { blocks: [{ type: 'paragraph', content: row.map(({ raw }) => raw) }] } };
    // An empty key stays an empty key.
    return i ? body : { ...(text === null && { text }), ...(content === null && { content }), ...body };
  });
}
