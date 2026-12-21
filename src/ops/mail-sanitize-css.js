// The stylesheet and style-attribute half of mail-sanitize.js: which CSS a mail keeps. It runs on built-ins taken at
// load (mail-sanitize-text.js): entries are cut into a list by an indexed loop, never by a generator whose `next` a
// page could replace, and kept declarations are joined the same way.
import {
  append, at, cut, holds, hit, joined, lower, lookup, matchesOf, max, opens, replaced, run, trimmed, trimmedEnd,
} from './mail-sanitize-text.js';

/** @typedef {(code: string, path: string, message: string) => void} Report */

const CSS_PROPERTIES = new Set((
  'background background-color color font font-family font-size font-style font-weight line-height letter-spacing ' +
  'text-align text-decoration text-transform vertical-align word-break overflow-wrap ' +
  'border-collapse border-spacing table-layout list-style-type list-style-position ' +
  'mso-line-height-rule mso-table-lspace mso-table-rspace mso-padding-alt mso-hide'
).split(' '));
const BOX = /^(?:(?:min-|max-)?(?:width|height)|(?:margin|padding)(?:-(?:top|right|bottom|left))?)$/;
const BORDER = /^border(?:-(?:top|right|bottom|left))?(?:-(?:width|style|color))?$/;
const LAYOUT = new Map([
  ['position', /^(?:static|relative)$/i], ['float', /^none$/i],
  ['display', /^(?:block|inline|inline-block|table|table-row|table-cell)$/i],
  ['white-space', /^(?:normal|pre-wrap|pre-line|break-spaces)$/i],
]);
const CSS_VALUE = /^(?:[\w\s#%,.+/-]|"[\w .-]+"|'[\w .-]+'|var\(\s*--(?:bark|ui)-[\w-]+\s*\))+$/;
const CSS_PART = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\\[\s\S]|[();]/g;
const CSS_RULE = /(?:([^{};]+)\{((?:[^{}]|\{[^{}]*\})*)\}|[^{};]+;)/gy;
const SELECTOR = /^(?:[\w.*#\s,>+~-]|:(?:root|hover|focus|active)\b)+$/;
const MEDIA = /^@media\s+(?:(?:only\s+)?screen\s+and\s+)?\(\s*/i;
const QUERY = /^(?:(?:min|max)-width\s*:\s*\d+(?:px|em|rem)|prefers-color-scheme\s*:\s*(?:light|dark))\s*\)$/i;
const DECLARATION = /^\s*([a-z-]+)\s*:([\s\S]*)$/i;

/** The CSS with each comment as one space. @param {string} source */
export const cssSource = (source) => replaced(CSS_PART, source, (part) => opens(part[0], '/*') ? ' ' : part[0]);

/** The source cut at each `;` outside parentheses, strings and escapes. @param {string} source */
function cssEntries(source) {
  /** @type {string[]} */ const entries = [];
  const parts = matchesOf(CSS_PART, source);
  let start = 0, depth = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i][0], index = parts[i].index;
    if (part === '(') depth++;
    if (part === ')') depth = max(0, depth - 1);
    if (part !== ';' || depth) continue;
    append(entries, cut(source, start, index));
    start = index + 1;
  }
  append(entries, cut(source, start));
  return entries;
}

/** @param {string | undefined} name @param {string} value */
function allowed(name, value) {
  if (name === undefined) return false;
  const layout = lookup(LAYOUT, name);
  return layout !== undefined ? hit(layout, value) : holds(CSS_PROPERTIES, name) || hit(BOX, name) || hit(BORDER, name);
}

/** The declarations a mail keeps, as `name: value;` pairs. @param {string} source @param {string} path
 * @param {Report} report */
export function declarations(source, path, report) {
  /** @type {string[]} */ const kept = [];
  const entries = cssEntries(source);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!trimmed(entry)) continue;
    const match = run(DECLARATION, entry);
    const name = match === null ? undefined : lower(match[1]);
    const raw = match === null ? '' : trimmed(match[2]);
    const important = hit(/!important$/i, raw);
    const value = important ? trimmedEnd(cut(raw, 0, raw.length - 10)) : raw;
    if (allowed(name, value) && hit(CSS_VALUE, value)) {
      append(kept, `${name}: ${value}${important ? ' !important' : ''};`);
    } else report('mail-css', name ? `${path}.${name}` : path, 'Disallowed CSS declaration');
  }
  return joined(kept, ' ');
}

/** The rules a mail keeps, one media level deep. @param {string} source @param {string} path @param {Report} report */
export function stylesheet(source, path, report, media = true) {
  /** @type {string[]} */ const kept = [];
  source = trimmedEnd(source);
  for (let offset = 0; offset < source.length;) {
    const rule = at(CSS_RULE, source, offset);
    const rulePath = `${path}[${offset}]`;
    if (!rule) {
      report('mail-css', rulePath, 'Malformed stylesheet rule');
      break;
    }
    offset += rule[0].length;
    const selector = rule[1] === undefined ? undefined : trimmed(rule[1]), body = rule[2];
    const head = selector === undefined ? null : run(MEDIA, selector);
    const prefix = head === null ? undefined : head[0];
    if (media && prefix && hit(QUERY, cut(/** @type {string} */ (selector), prefix.length))) {
      const css = stylesheet(body, rulePath, report, false);
      if (css) append(kept, `${selector} { ${css} }`);
    } else if (selector && hit(SELECTOR, selector) && (body === undefined || !hit(/[{}]/, body))) {
      const css = declarations(body, rulePath, report);
      if (css) append(kept, `${selector} { ${css} }`);
    } else report('mail-css', rulePath, 'Disallowed CSS rule');
  }
  return joined(kept, '\n');
}
