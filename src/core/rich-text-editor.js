import { createTransactions } from '../history/transactions.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { boxText, formatRuns, revise } from '../ops/paragraph-edit.js';

/** Headless editing of one portable paragraph. Offsets match textarea selectionStart and selectionEnd.
 * @param {unknown} [value] Plain text or a previously serialized paragraph. */
export function createRichTextEditor(value = '') {
  let runs = typeof value === 'string' ? [{ text: value }] : paragraphRuns(value);
  if (!runs) throw new TypeError('Expected one paragraph with bold, italic and link formatting.');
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
      if (words !== before) edit('Edited paragraph', revise(runs, before, words));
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
