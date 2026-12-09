// A form in the Terminal preview (decision 0008, Stage 1): a terminal cannot fill in a Web form, so its pane lists
// what the form asks, one row per question (`label: [ value ]`, a dash when nothing is filled in), then its submit
// action as `[ label ]` with `→ destination` when the destination is safe to show, as an action pane's link row does.
import { formWords } from '../model/form-words.js';
import { CONTROLS, width, wrap } from './tui-cells.js';

/**
 * A form pane's detail paragraphs, or null for any other block: its intro, its field rows (one paragraph whose
 * rows are separated by `\n`, each wrapped on its own) and its submit row. Pass the block as the surface shows it.
 * @param {unknown} block @returns {string[] | null}
 */
export function formDetail(block) {
  const form = formWords(block);
  if (!form) return null;
  const { intro, fields, submit, href } = form;
  // The pane cannot show format characters visibly or round-trip whitespace through wrapping and padding.
  const shown = CONTROLS.test(href) || /[\s\p{Cf}]/u.test(href) ? '' : href;
  return [intro, fields.map(({ label, value }) => `${label}${/[?:]$/.test(label) ? '' : ':'} [ ${value} ]`).join('\n'),
    `[ ${submit} ]${shown ? ` → ${shown}` : ''}`].filter(Boolean);
}

/**
 * Wrap one form row at word boundaries, in `cols` cells. A continuation row starts with the space it broke at, so it
 * hangs one cell in and removing pane padding recovers the row; a word wider than the pane breaks as `wrap` does.
 * @param {string} row @param {number} cols @returns {string[]}
 */
export function wrapWords(row, cols) {
  const lines = [];
  let line = '';
  for (const word of row.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (!line || width(next) <= cols) line = next;
    else {
      lines.push(line);
      line = ` ${word}`;
    }
  }
  lines.push(line);
  return lines.flatMap((text) => (width(text) > cols ? wrap(text, cols) : [text]));
}
