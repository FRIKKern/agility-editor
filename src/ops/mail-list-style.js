// How Email sets a list, as mail-list.js writes it and mail-markup.js reads it back: a real `<ul>` or `<ol>`, so a
// screen reader in a mail app says it is a list and how long. Inline styles only, as mail apps drop style sheets.
// Outlook's Word engine indents a list by its margin and ignores padding, so both are set the same everywhere. Each
// level draws the bullet browsers draw (disc, circle, square, as list-items.js names them), a numbered list keeps
// its `start`, and a task list draws no bullet: its box is in its words, and `role="list"` keeps it a list where a
// reader drops a list with no bullets (as /live does). The items sit 4px apart, as on Web.
// Every built-in is taken at module load, so a page that replaces a RegExp, String or Number member, or plants an
// index or key on Array.prototype or Object.prototype, changes no list's style and no reading of its markup. Only a
// string is read as markup and only a whole number as a place or a level, so no toString or valueOf ever runs.
import { orFlat } from './mail-column-top.js';
import { ESCAPED } from './mail-preheader.js';

const apply = Reflect.apply, freeze = Object.freeze, isSafeInteger = Number.isSafeInteger;
const exec = RegExp.prototype.exec, startsWith = String.prototype.startsWith, Pattern = RegExp, Refused = TypeError;

// Lists nest at most this deep (list-items.js reads six levels below the block).
const LEVELS = 7;
const BULLETS = freeze(['disc', 'circle', 'square']);
export const LIST_ITEM = ' style="margin: 0 0 4px;"';

/** @param {unknown} value @returns {value is number} a whole number from 0 */
const whole = (value) => typeof value === 'number' && apply(isSafeInteger, undefined, [value]) && value >= 0;

/** The style of a list at `level`: the block's own list keeps the space around a block, a nested one sits tight.
 * A level that is not a whole number from 0, or a kind other than these, is refused with a TypeError.
 * @param {number} level @param {'decimal' | 'none' | undefined} [kind] */
export function listBox(level, kind) {
  if (!whole(level)) throw new Refused('a list level is a whole number from 0');
  if (kind !== undefined && kind !== 'decimal' && kind !== 'none') throw new Refused('a list kind is decimal or none');
  return ` style="margin: ${level ? '4px 0 0' : '1em 0 1em'} 24px; padding: 0;`
    + ` list-style-type: ${kind ?? BULLETS[level % BULLETS.length]};"${kind === 'none' ? ' role="list"' : ''}`;
}

/** @type {readonly RegExp[]} */
const OPEN = (() => {
  /** @type {RegExp[]} */ const open = [];
  for (let at = 0; at < LEVELS; at += 1) {
    const box = (/** @type {'decimal' | 'none'} */ kind) => at ? listBox(at, kind) : orFlat(listBox(at, kind));
    open[at] = new Pattern(
      `<(ul)(?:${box()}|${box('none')})>|<(ol)(?: start="-?\\d{1,16}")?${box('decimal')}>`, 'y');
  }
  return freeze(open);
})();
const ITEM = new Pattern(`<li${LIST_ITEM}>(?:<div dir="auto">${ESCAPED}</div>|${ESCAPED})`, 'y');

/** The match of the sticky `pattern` at `at` in `html`, and where it ends, or null.
 * @param {RegExp} pattern @param {string} html @param {number} at */
function stuck(pattern, html, at) {
  pattern.lastIndex = at;
  /** @type {RegExpExecArray | null} */ const found = apply(exec, pattern, [html]);
  return found === null ? null : { found, end: pattern.lastIndex };
}

/** @param {string} html @param {string} text @param {number} at */
const opens = (html, text, at) => apply(startsWith, html, [text, at]);

/** Read a list and its nested items, including older mail with unwrapped item text. Return -1 for invalid markup,
 * and for markup that is not a string, a place that is not a whole number from 0, or a level past the deepest.
 * @param {string} html @param {number} at
 */
export function readList(html, at, depth = 0) {
  if (typeof html !== 'string' || !whole(at) || !whole(depth) || depth >= LEVELS) return -1;
  const list = stuck(OPEN[depth], html, at);
  if (!list) return -1;
  const end = `</${list.found[1] ?? list.found[2]}>`;
  at = list.end;
  do {
    const item = stuck(ITEM, html, at);
    if (!item) return -1;
    at = item.end;
    while (opens(html, '<ul', at) || opens(html, '<ol', at)) {
      at = readList(html, at, depth + 1);
      if (at < 0) return -1;
    }
    if (!opens(html, '</li>', at)) return -1;
    at += '</li>'.length;
  } while (opens(html, '<li', at));
  return opens(html, end, at) ? at + end.length : -1;
}
