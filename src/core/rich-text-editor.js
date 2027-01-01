import { createTransactions } from '../history/transactions.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { boxText, formatRuns, revise } from '../ops/paragraph-edit.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
const WORDS = new Intl.Segmenter('und', { granularity: 'word' });
const parts = text => [...WORDS.segment(text)].filter(part => /\S/.test(part.segment));

/** Without a caret, try keeping whole words in order. A shared prefix can take “the” from “theatre”.
 * @param {Run[]} runs @param {string} before @param {string} after */
function keepWords(runs, before, after) {
  if (!runs.some(run => run.href || run.italic)) return;
  if (after.startsWith(before + '\n')) return; // A new line still continues the last run.
  const old = parts(before), next = parts(after), adding = old.length < next.length;
  if (old.length === next.length || !old.length || !next.length) return;
  if (old.filter(p => p.isWordLike).length === next.filter(p => p.isWordLike).length) return;
  const [short, long] = adding ? [old, next] : [next, old];

  // The last possible place for each word leaves room for every word after it.
  const last = [];
  for (let i = short.length - 1, j = long.length; i >= 0; i--) {
    while (j && long[j - 1].segment !== short[i].segment) j--;
    if (!j) return;
    last[i] = --j;
  }
  // Prefer a marked copy of a repeated word if that leaves space for the rest.
  const marked = new Map(), preferred = [];
  if (!adding) {
    for (let i = old.length - 1, j = runs.length, start = before.length; i >= 0; i--) {
      const { index, segment } = old[i];
      while (start > index) start -= runs[--j].text.length;
      if (runs[j].href || runs[j].italic) marked.set(segment, i);
      preferred[i] = marked.get(segment);
    }
  }

  /** @type {Run[]} */ const result = [];
  let at = 0, index = 0, start = 0;
  const advance = (end, keep) => {
    while (at < end) {
      const run = runs[index], stop = start + run.text.length;
      const text = before.slice(at, Math.min(stop, end));
      if (keep && text) result.push({ ...run, text });
      at += text.length;
      if (at === stop) { start = stop; index++; }
    }
  };
  function gap(from, end, text) {
    if (before.slice(from, end) === text) return;
    advance(from, true);
    const left = result.at(-1), first = index;
    advance(end, false);
    if (!text) return;
    // Only extend a mark that spans the entire gap, including both neighbours.
    /** @type {Run} */ const run = { text };
    if (left && end < before.length) {
      const span = runs.slice(first, index + 1);
      if (left.italic && span.every(part => part.italic)) run.italic = true;
      if (left.href && span.every(part => part.href === left.href && part.link?.says === left.link?.says))
        Object.assign(run, { href: left.href, link: left.link });
    }
    result.push(run);
  }
  let from = 0, to = 0, j = 0;
  for (const [i, { segment }] of short.entries()) {
    while (long[j].segment !== segment) j++;
    if (preferred[j] <= last[i]) j = preferred[j];
    const a = old[adding ? i : j].index, b = next[adding ? j : i].index;
    gap(from, a, after.slice(to, b));
    from = a + segment.length;
    to = b + segment.length;
    j++;
  }
  gap(from, before.length, after.slice(to));
  advance(before.length, true);
  return result;
}

/** Headless editing of one portable paragraph. Offsets match textarea selectionStart and selectionEnd.
 * @param {unknown} [value] Plain text or a previously serialized paragraph. */
export function createRichTextEditor(value = '') {
  let runs = typeof value === 'string' ? [{ text: value }] : paragraphRuns(value);
  if (!runs) throw new TypeError('Expected one paragraph with italic and link formatting.');
  let previous = '';
  runs = runs.flatMap(run => {
    if (!run.text) return [run];
    const text = boxText(run.text, previous);
    previous = run.text;
    return text ? [{ ...run, text }] : [];
  });
  const text = () => runs.map(run => run.text).join('');
  // Both operations produce fresh runs. The previous runs are the exact inverse, including every mark.
  const history = createTransactions({ apply: (before, after) => ({ section: after, inverse: before }) });
  const edit = (label, next) => {
    runs = history.gesture(runs, label, [next], { text: true }).section;
  };
  function step(side) {
    const result = history[side](runs);
    if (result) runs = result.section;
    return Boolean(result);
  }
  return {
    get text() { return text(); },
    /** @param {string} words */
    setText(words) {
      if (typeof words !== 'string') throw new TypeError('Expected paragraph text.');
      words = boxText(words);
      const before = text();
      if (words !== before) edit('Edited paragraph', keepWords(runs, before, words) ?? revise(runs, before, words));
    },
    /** @param {number} start @param {number} end */
    toggleItalic(start, end) { edit('Italic', formatRuns(runs, start, end, 'italic')); },
    /** @param {number} start @param {number} end @param {string} href Empty to remove the link. */
    setLink(start, end, href) { edit('Link', formatRuns(runs, start, end, 'link', href)); },
    undo: () => step('undo'),
    redo: () => step('redo'),
    serialize: () => portableParagraph(runs),
  };
}
