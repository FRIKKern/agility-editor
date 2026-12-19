// The HTML and CSS reader of mail-compat.js: balanced Tier-1 mail markup as a tree of parts, its head's stylesheets
// as rules, and a style attribute as declarations. Every part, rule and split record is built here with no prototype,
// lists are built by index (mail-compat-text.js), and each token, attribute, rule and declaration is charged to the
// call's budget.
import {
  append, charge, cut, find, lowered, mapAt as attrMap, mapHolds, mapPut, matches, nameSet, newMap, pattern,
  replaceEach, run, stripOnce, tail, trimmed, trimmedEnd,
} from './mail-compat-text.js';

/** @typedef {import('./mail-compat.js').Part} Part */
/** @typedef {import('./mail-compat.js').Rule} Rule */
/** @typedef {{ head: Part[], body: Part[], bodyElement?: Part }} Mail */

export const VOID = nameSet('br hr img meta link');
const RAW = nameSet('style title script textarea');
const RAW_CLOSE = { __proto__: null, style: /<\/style\s*>/gi, title: /<\/title\s*>/gi, script: /<\/script\s*>/gi,
  textarea: /<\/textarea\s*>/gi };
const TOKEN = String.raw`<!--([\s\S]*?)-->|<!doctype\s+html\s*>|<\/([a-z][\w:-]*)\s*>` + '|' +
  String.raw`<([a-z][\w:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>|([^<]+)`;
const ATTRIBUTE = String.raw`\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>` + '`' + String.raw`]+)))?`;
const SELF_CLOSE = /^\s*\/$/, CONDITIONAL = /^\s*\[\s*(?:if|endif)\b/i, MEDIA = /^@media\s/i, BRACE = /[{}]/;
const DARK_QUERY = /^@media\s+(?:screen\s+and\s+)?\(\s*prefers-color-scheme\s*:\s*dark\s*\)$/i;
const IMPORTANT = /\s*!important\s*$/i, STYLESHEET = /\bstylesheet\b/i, CSS_TYPE = /^text\/css$/i;

/** @param {string} tag @param {string} [text] @returns {Part} */
export const part = (tag, text) =>
  /** @type {Part} */ ({ __proto__: null, tag, text, attrs: /** @type {Map<string, string>} */ (newMap()),
    children: [] });

/** Reads a start tag's attributes into `node`; a repeated name is no mail. @param {Part} node @param {string} source */
function readAttributes(node, source) {
  const attribute = pattern(ATTRIBUTE, 'gy');
  source = trimmedEnd(source);
  for (let at = 0; at < source.length; at = attribute.lastIndex) {
    charge();
    if (VOID[node.tag] && matches(SELF_CLOSE, cut(source, at))) return true;
    attribute.lastIndex = at;
    const match = run(attribute, source);
    if (match === null) return false;
    const name = lowered(match[1]);
    if (mapHolds(node.attrs, name)) return false;
    mapPut(node.attrs, name, match[2] ?? match[3] ?? match[4] ?? '');
  }
  return true;
}

/** The tree of balanced mail HTML under a '#root' part, or undefined.
 * @param {string} html @returns {Part | undefined} */
export function readHtml(html) {
  const token = pattern(TOKEN, 'giy');
  const root = part('#root');
  /** @type {Part[]} */ const stack = [root];
  let doctype = false;
  while (token.lastIndex < html.length) {
    charge();
    const match = run(token, html);
    if (match === null) return;
    const comment = match[1], end = match[2], start = match[3], attrs = match[4], content = match[5];
    const parent = stack[stack.length - 1];
    if (comment !== undefined) {
      if (matches(CONDITIONAL, comment)) append(parent.children, part('#conditional', comment));
    } else if (end) {
      if (stack.length === 1 || parent.tag !== lowered(end)) return;
      stack.length -= 1;
    } else if (start) {
      const node = part(lowered(start));
      if (!readAttributes(node, attrs)) return;
      append(parent.children, node);
      if (RAW[node.tag]) {
        const close = RAW_CLOSE[node.tag];
        close.lastIndex = token.lastIndex;
        const stop = run(close, html);
        if (stop === null) return;
        node.text = cut(html, token.lastIndex, stop.index);
        token.lastIndex = close.lastIndex;
      } else if (!VOID[node.tag]) append(stack, node);
    } else if (content !== undefined && trimmed(content)) {
      append(parent.children, part('#text', content));
    } else if (content === undefined) {
      if (doctype || parent !== root || root.children.length) return;
      doctype = true;
    }
  }
  return stack.length === 1 ? root : undefined;
}

/** The head and body of a read mail, or undefined. @param {Part} root @returns {Mail | undefined} */
export function splitMail(root) {
  const nodes = root.children, first = nodes[0];
  if (first !== undefined && first.tag === 'html') {
    const head = first.children[0], body = first.children[1];
    if (nodes.length !== 1 || first.children.length !== 2 || head?.tag !== 'head' || body?.tag !== 'body') return;
    return /** @type {Mail} */ ({ __proto__: null, head: tail(head.children, 0), body: tail(body.children, 0),
      bodyElement: body });
  }
  for (let at = 0; at < nodes.length; at++) {
    const tag = nodes[at].tag;
    if (tag === 'meta' || tag === 'style') continue;
    /** @type {Part[]} */ const head = [];
    for (let i = 0; i < at; i++) append(head, nodes[i]);
    return /** @type {Mail} */ ({ __proto__: null, head, body: tail(nodes, at) });
  }
}

/** A style's declarations as [name, value] pairs, a custom property's name kept as written.
 * @param {string} [source] @returns {string[][]} */
export function declarations(source = '') {
  source = replaceEach(/\/\*[\s\S]*?\*\//g, source, () => '');
  /** @type {string[][]} */ const out = [];
  for (let from = 0; from <= source.length;) {
    charge();
    const semi = find(source, ';', from), end = semi < 0 ? source.length : semi;
    const entry = cut(source, from, end), colon = find(entry, ':');
    from = end + 1;
    if (colon < 0) continue;
    const name = trimmed(cut(entry, 0, colon));
    const value = trimmed(stripOnce(IMPORTANT, cut(entry, colon + 1)));
    append(out, [cut(name, 0, 2) === '--' ? name : lowered(name), value]);
  }
  return out;
}

/** @param {string} css @param {Rule['mode']} [mode] @returns {Rule[] | undefined} */
function readRules(css, mode = 'base') {
  const rule = /([^{}]+)\{((?:[^{}]|\{[^{}]*\})*)\}/gy;
  /** @type {Rule[]} */ const rules = [];
  css = trimmedEnd(css);
  for (let at = 0; at < css.length; at = rule.lastIndex) {
    charge();
    rule.lastIndex = at;
    const match = run(rule, css);
    if (match === null) return;
    const selector = trimmed(match[1]);
    if (mode === 'base' && matches(MEDIA, selector)) {
      const inner = readRules(match[2], matches(DARK_QUERY, selector) ? 'dark' : 'other');
      if (!inner) return;
      for (let i = 0; i < inner.length; i++) append(rules, inner[i]);
    } else if (!selector || cut(selector, 0, 1) === '@' || matches(BRACE, match[2])) return;
    else append(rules, /** @type {Rule} */ ({ __proto__: null, selector, mode, styles: declarations(match[2]) }));
  }
  return rules;
}

/** The rules of a head's style elements, or undefined when a sheet is linked, scoped or unreadable.
 * @param {Part[]} head @returns {Rule[] | undefined} */
export function stylesheets(head) {
  /** @type {Rule[]} */ const rules = [];
  for (let at = 0; at < head.length; at++) {
    const node = head[at], attrs = node.attrs;
    if (node.tag === 'link' && matches(STYLESHEET, attrMap(attrs, 'rel'))) return;
    if (node.tag !== 'style') continue;
    if (mapHolds(attrs, 'media') || !matches(CSS_TYPE, attrMap(attrs, 'type') ?? 'text/css')) return;
    const css = replaceEach(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, node.text ?? '',
      (found) => cut(found, 0, 1) === '/' ? '' : '""');
    const sheet = readRules(css);
    if (!sheet) return;
    for (let i = 0; i < sheet.length; i++) append(rules, sheet[i]);
  }
  return rules;
}

