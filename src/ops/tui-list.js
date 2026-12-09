// How Terminal draws a list block inside its pane: one row per item starting at the pane's left edge with its marker
// ("•", "3.", "☐"), the words wrapping at spaces under the words (a hanging indent), and nested lists under their
// item's words. Numbers are padded to the widest in their list so the words line up. The first row starts with its
// marker, never with the two-space indent of the pane's label rows, so the frame check reads where the list begins.
// Markers and numbering come from the reader Web and Email share (list-items.js); a bound list draws no rows here.
import { listMarker, listOf } from '../model/list-items.js';
import { width, wrap } from './tui-cells.js';

/** @typedef {import('../model/list-items.js').List} List */

/** Words fill each row; a word wider than a row is cut at the row's end. @param {string} text @param {number} room */
function wordWrap(text, room) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (width(next) <= room) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    const parts = wrap(word, room);
    for (let i = 0; i < parts.length - 1; i++) lines.push(parts[i]);
    line = parts.at(-1);
  }
  return [...lines, line];
}

/**
 * The list rows, each at most `cols` cells and without trailing spaces. When nesting leaves no room for words, the
 * nested list starts at the pane's edge again rather than running past it.
 * @param {List} list @param {number} cols @returns {string[]}
 */
export function listRows(list, cols, indent = 0, level = 0) {
  const markers = list.items.map((_, index) => listMarker(list, index, level));
  const hang = markers.reduce((most, marker) => Math.max(most, width(marker)), 0) + 1;
  const lead = indent + hang < cols ? indent : 0;
  const room = Math.max(1, cols - lead - hang);
  return list.items.flatMap((item, index) => {
    const marker = markers[index].padEnd(markers[index].length + hang - width(markers[index]));
    const lines = wordWrap(item.text, room);
    const own = lines.map((line, i) => (' '.repeat(lead) + (i ? ' '.repeat(hang) : marker) + line).trimEnd());
    return [...own, ...item.lists.flatMap((nested) => listRows(nested, cols, lead + hang, level + 1))];
  });
}

/** The list a pane draws, or undefined. @param {{ block?: unknown }} node */
export function paneList(node) {
  return listOf(node.block) ?? undefined;
}
