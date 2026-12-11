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

// The list grammar, one pattern per level so each list is closed by its own tag and draws its own level's style.
// The deepest level holds no list.
const ITEM = (/** @type {string} */ inner) => `<li${LIST_ITEM}>${ESCAPED}${inner && `(?:${inner})*`}</li>`;
const level = (/** @type {number} */ at, /** @type {string} */ inner) => {
  const items = `(?:${ITEM(inner)})+`;
  return `<ul(?:${listBox(at)}|${listBox(at, 'none')})>${items}</ul>`
    + `|<ol(?: start="-?\\d{1,16}")?${listBox(at, 'decimal')}>${items}</ol>`;
};
/** A whole list, nested lists and all, as a pattern source. */
export const LIST = Array.from({ length: LEVELS }, (_, at) => at).reduceRight((inner, at) => level(at, inner), '');
