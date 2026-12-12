// How Email sets a list, as mail-list.js writes it and mail-markup.js reads it back: a real `<ul>` or `<ol>`, so a
// screen reader in a mail app says it is a list and how long. Inline styles only, as mail apps drop style sheets.
// Outlook's Word engine indents a list by its margin and ignores padding, so both are set the same everywhere. Each
// level draws the bullet browsers draw (disc, circle, square, as list-items.js names them), a numbered list keeps
// its `start`, and a task list draws no bullet: its box is in its words, and `role="list"` keeps it a list where a
// reader drops a list with no bullets (as /live does). The items sit 4px apart, as on Web.
import { ESCAPED } from './mail-preheader.js';

// Lists nest at most this deep (list-items.js reads six levels below the block).
const LEVELS = 7;
const BULLETS = ['disc', 'circle', 'square'];
export const LIST_ITEM = ' style="margin: 0 0 4px;"';

/** The style of a list at `level`: the block's own list keeps the space around a block, a nested one sits tight.
 * @param {number} level @param {'decimal' | 'none' | undefined} [kind] */
export const listBox = (level, kind) => ` style="margin: ${level ? '4px 0 0' : '1em 0 1em'} 24px; padding: 0;`
  + ` list-style-type: ${kind ?? BULLETS[level % BULLETS.length]};"${kind === 'none' ? ' role="list"' : ''}`;

const OPEN = Array.from({ length: LEVELS }, (_, at) => new RegExp(
  `<(ul)(?:${listBox(at)}|${listBox(at, 'none')})>|<(ol)(?: start="-?\\d{1,16}")?${listBox(at, 'decimal')}>`, 'y'));
const ITEM = new RegExp(`<li${LIST_ITEM}>(?:<div dir="auto">${ESCAPED}</div>|${ESCAPED})`, 'y');

/** Read a list and its nested items, including older mail with unwrapped item text. Return -1 for invalid markup.
 * @param {string} html @param {number} at
 */
export function readList(html, at, depth = 0) {
  const opening = OPEN[depth];
  if (!opening) return -1;
  opening.lastIndex = at;
  const list = opening.exec(html);
  if (!list) return -1;
  const end = `</${list[1] ?? list[2]}>`;
  at = opening.lastIndex;
  do {
    ITEM.lastIndex = at;
    if (!ITEM.test(html)) return -1;
    at = ITEM.lastIndex;
    while (html.startsWith('<ul', at) || html.startsWith('<ol', at)) {
      at = readList(html, at, depth + 1);
      if (at < 0) return -1;
    }
    if (!html.startsWith('</li>', at)) return -1;
    at += '</li>'.length;
  } while (html.startsWith('<li', at));
  return html.startsWith(end, at) ? at + end.length : -1;
}
