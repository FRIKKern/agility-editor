// A paragraph's `content` as PortableDoc stores it: a list of runs whose words are in `value`, with marks, and link,
// strong, em and code nodes whose words are in `children`. The values are the copies mail-render-read.js made: own
// data with no prototype. Only words are drawn, never a name, a label or a setting beside them.
import { ABSOLUTE, escape, safeUrl } from './mail-markup.js';
import { escapeText, isBreak, MAX_DEPTH, MAX_TEXT, refuse } from './mail-text.js';
import { isList, isRecord, matches } from './mail-render-read.js';
import { safeActionUrl } from '../model/page-url.js';

/** @typedef {{ __proto__?: null, strong?: boolean, em?: boolean, code?: boolean, href?: string }} Style */

/** @type {Record<string, 'strong' | 'em' | 'code'>} */
const TAGS = Object.freeze(/** @type {any} */ (
  { __proto__: null, bold: 'strong', strong: 'strong', italic: 'em', em: 'em', code: 'code' }));
const PLAIN = /** @type {Style} */ (Object.freeze({ __proto__: null }));
const MAX_STEPS = 1_000_000;

/** An address a reader can open from the message, else ''. A place on the page has none there. @param {any} node */
function address(node) {
  const href = safeActionUrl(node.href ?? node.url ?? (isRecord(node.attrs) ? node.attrs.href : undefined));
  return href && matches(ABSOLUTE, href) && safeUrl(href, true) ? href : '';
}

/** `style` with what a node's or a mark's type adds; a link inside a link adds nothing. @param {any} node
 * @param {Style} style @returns {Style} */
function styled(node, style) {
  const type = typeof node === 'string' ? node : isRecord(node) ? node.type : undefined;
  if (type === 'link') {
    return style.href || typeof node === 'string' ? style : { __proto__: null, ...style, href: address(node) };
  }
  const tag = typeof type === 'string' ? TAGS[type] : undefined;
  return tag ? { __proto__: null, ...style, [tag]: true } : style;
}

/** The markup of words stored as runs, or undefined for content the renderer already reads: text, or a list or record
 * whose every part has its own `text` or `content`. Past the depth or length mail-text.js allows, it is refused.
 * @param {unknown} value @returns {string | undefined} */
export function runsMarkup(value) {
  let out = '', open = '', steps = 0, stored = false;
  /** @param {string} piece */
  const add = (piece) => {
    if (out.length + piece.length > MAX_TEXT) refuse('mail-text', `text longer than ${MAX_TEXT} characters`);
    out += piece;
  };
  /** One link holds all its runs. @param {string} [href] */
  const inLink = (href = '') => {
    if (href === open) return;
    add((open && '</a>') + (href && `<a href="${escape(href)}">`));
    open = href;
  };
  /** @param {unknown} text @param {Style} style */
  const say = (text, style) => {
    const words = escapeText(`${text}`, true);
    if (!words) return;
    inLink(style.href);
    add((style.strong ? '<strong>' : '') + (style.em ? '<em>' : '') + (style.code ? '<code>' : ''));
    add(words);
    add((style.code ? '</code>' : '') + (style.em ? '</em>' : '') + (style.strong ? '</strong>' : ''));
  };
  /** @param {unknown[]} list @param {Style} style @param {number} depth @param {boolean} [blocks] */
  const each = (list, style, depth, blocks = false) => {
    for (let i = 0; i < list.length; i++) {
      if (blocks && i) inLink(), add('<br>');
      walk(list[i], style, depth + 1, blocks);
    }
  };
  /** @param {any} node @param {Style} style @param {number} depth @param {boolean} [block] */
  const walk = (node, style, depth, block = false) => {
    if (++steps > MAX_STEPS) refuse('mail-text', `text longer than ${MAX_TEXT} characters`);
    if (node == null) return;
    if (typeof node !== 'object') return say(node, style);
    if (depth >= MAX_DEPTH) refuse('mail-text', `content nested past ${MAX_DEPTH} levels`);
    if (isList(node)) return each(node, style, depth);
    if (isList(node.blocks)) return each(node.blocks, style, depth + 1, true);
    let look = styled(node, style);
    if (isList(node.marks)) for (let i = 0; i < node.marks.length; i++) look = styled(node.marks[i], look);
    const own = node.text ?? node.content;
    if (own != null || node.text === null || node.content === null) return walk(own, look, depth + 1);
    const { type, value: words, children } = node;
    // The renderer refuses a part with neither, so nothing it draws today comes past here.
    const known = isBreak(type) || ((type === 'text' || type === 'code') && typeof words === 'string')
      || isList(children);
    if (!known && (block || typeof type !== 'string'))
      refuse('mail-text', 'expected plain text or text-bearing content');
    stored = true;
    if (isBreak(type)) {
      // A break never opens a link: one with no words would be a link to nothing.
      if (open !== look.href) inLink();
      add('<br>');
    } else if ((type === 'text' || type === 'code') && typeof words === 'string') say(words, look);
    else if (isList(children)) each(children, look, depth);
  };
  if (value === null || typeof value !== 'object') return;
  walk(value, PLAIN, 0);
  inLink();
  return stored ? out : undefined;
}
