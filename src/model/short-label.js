const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Cut a label to `max` graphemes (48 unless given) at a word, never inside a grapheme; keep a plain cut when the
 * word cut keeps < half. A cut after a sentence's end drops its stop or comma, so the ellipsis never follows one.
 * @param {string} label @param {number} [max] */
export function shortLabel(label, max = 48) {
  const words = label.replace(/\s+/g, ' ');
  const chars = Array.from(GRAPHEMES.segment(words), ({ segment }) => segment);
  if (chars.length <= max) return words;
  const head = chars.slice(0, max - 1).join('');
  const cut = head.replace(/\s+\S*$/, '');
  return `${(cut.length * 2 >= head.length ? cut : head).replace(/(?<!\.)[.,;:]$/, '')}…`;
}

/** A name without the full stop that ends its sentence, so a dash or a verb can follow it; an ellipsis keeps its dots.
 * @param {string} name */
export const withoutStop = (name) => name.replace(/(?<!\.)\.$/, '');
