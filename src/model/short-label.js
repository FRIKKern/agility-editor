const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Cut a label to 48 graphemes at a word, never inside a grapheme; keep a plain cut when the word cut keeps < half.
 * @param {string} label */
export function shortLabel(label) {
  const words = label.replace(/\s+/g, ' ');
  const chars = Array.from(GRAPHEMES.segment(words), ({ segment }) => segment);
  if (chars.length <= 48) return words;
  const head = chars.slice(0, 47).join('');
  const cut = head.replace(/\s+\S*$/, '');
  return `${cut.length * 2 >= head.length ? cut : head}…`;
}
