import { createTransactions } from '../history/transactions.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { boxText, formatRuns, revise } from '../ops/paragraph-edit.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
const WORDS = new Intl.Segmenter('und', { granularity: 'word' });
const parts = text => [...WORDS.segment(text)];
const sameLink = (a, b) => a?.href && a.href === b.href && a.link?.says === b.link?.says;

/** Without a caret, try keeping whole words in order. A shared prefix can take “the” from “theatre”.
 * @param {Run[]} runs @param {string} before @param {string} after */
function keepWords(runs, before, after) {
  if (!runs.some(run => run.href || run.italic)) return;
  if (after.startsWith(before + '\n')) return; // A new line still continues the last run.
  const old = parts(before), next = parts(after), adding = old.length < next.length;
  if (old.length === next.length || !old.length || !next.length) return;
  if (old.filter(p => p.isWordLike).length === next.filter(p => p.isWordLike).length) return;
  const [short, long] = adding ? [old, next] : [next, old];

  // Keep the common ends intact, including their spaces. Don't take "New"
  // from one place and "York" from another.
  const extra = long.length - short.length;
  let head = 0, end = short.length;
  while (head < end && short[head].segment === long[head].segment) head++;
  while (end && short[end - 1].segment === long[end - 1 + extra].segment) end--;
  if (head < end) {
    // A single edit inside a word or a stretch of spaces still belongs to revise.
    let first = 0;
    while (before[first] === after[first]) first++;
    if (before.endsWith(after.slice(first)) || after.endsWith(before.slice(first))) return;
  }
  // If several cuts fit, avoid splitting a marked phrase or detaching punctuation.
  let copy;
  if (head > end) {
    const inside = new Set();
    let at = 0, j = 0, previous;
    for (const run of runs) {
      const stop = at + run.text.length;
      while (j < old.length && old[j].index < stop) {
        const { index, segment } = old[j];
        if (run.href || run.italic) {
          if (index > at || (previous?.italic && run.italic) || sameLink(previous, run)) inside.add(j);
          // With just one word left, keep a marked copy, including a link within it.
          if (!adding && short.length === 1 && segment === short[0].segment) copy ??= j;
        }
        if (index + segment.length > stop) break;
        j++;
      }
      if (run.text) previous = run;
      at = stop;
    }
    const tight = part => part && /\S/.test(part.segment);
    for (let i = head; i >= end; i--) {
      if (inside.has(i) || (!adding && inside.has(i + extra))) continue;
      if (tight(short[i - 1]) && (tight(short[i]) || tight(long[i]))) continue;
      head = i;
      break;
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
      if (left.href && span.every(part => sameLink(left, part)))
        Object.assign(run, { href: left.href, link: left.link });
    }
    result.push(run);
  }
  let from = 0, to = 0, j = 0;
  for (const [i, { segment }] of short.entries()) {
    if (i >= Math.max(head, end)) j = i + extra;
    if (copy !== undefined) j = copy;
    while (j < long.length && long[j].segment !== segment) j++;
    if (j > i + extra) return;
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
