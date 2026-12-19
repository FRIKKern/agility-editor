// The VML fallback auditor. Its markup is a string it never reads past `typeof`, its options are read once per call as
// own data, and every String, RegExp, Map and URL member it uses is the one mail-vml-read.js took at load: lists are
// built and emptied by index, never by push, pop, splice, spread or a live iterator.
import {
  append, cut, has, lowered, mapAt, mapPut, matches, newMap, option, opensAt, pattern, put, readOptions, run,
  substitute, trimmed, trimmedEnd,
} from './mail-vml-read.js';
import { decode, emailSurface, safeUrl, XML_CHAR } from './mail-vml-text.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ names: string[], values: Record<string, string> }} Attributes */

const TOKEN = [
  String.raw`<!--\[\s*if\b(?<condition>[^\]]*)\]>(?<revealed><!--(?:\s*--)?>)?`,
  String.raw`(?<end><!--)?<!\[\s*(?<endif>endif)\s*\]-->`,
  String.raw`<!--(?<comment>[\s\S]*?)--!?>|<!doctype\s+html\s*>`,
  String.raw`<\/(?<close>[a-z][\w:-]*)\s*>`,
  String.raw`<(?<open>[a-z][\w:-]*)(?=[\s/>])(?<attrs>(?:[^<>"']|"[^"]*"|'[^']*')*)>`,
  String.raw`(?<text>[^<]+)`,
].join('|');
const ATTRIBUTE = String.raw`\s+([^\s"'<>/=` + '`' + String.raw`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>` +
  '`' + String.raw`]+)))?`;
const CSS_URL = String.raw`\burl\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()]*?))\s*\)|\burl\s*\(`;
const BAD_ENTITY = /&(?!(?:lt|gt|amp|quot|apos|#\d+|#x[\da-fA-F]+);)/;
const URL_ATTR = /^(?:(?:xlink:)?href|src|background|action|formaction|poster|cite)$/;
const HTML_BLOCK = /^(?:table|div|section|article)$/i;
const RAW_TEXT = /^(?:style|script|textarea|title)$/;
const XML_NAME = /^(?:v|w):/, XML_CLOSE = /^(?:v|w):/i, SHAPE = /^v:(?:rect|roundrect)$/, HANDLER = /^on/;
const ATTR_NAME = /^[a-z_:][\w:.-]*$/i, ANGLE_OR_DASHES = /[<>]|--/, SPACES = /\s+/g;
const XML_TAIL = /\/\s*$/, HTML_TAIL = /(?<=[\s"']|^)\/\s*$/, HIDDEN_END = /--!?>|<!\[endif\]/i;
const RAW_HIDDEN = /--|<!\[endif\]/i, TEXT_HIDDEN = /--|\]>/, CONDITIONAL = /^\s*\[\s*(?:if|endif)\b/i;
const REVEALED = /^!\s*mso$/, HIDDEN = /^(?:mso(?: \d+)?|(?:gte?|lte?) mso \d+)$/;

/** `text` without its first match of `re`. @param {RegExp} re @param {string} text */
function strip(re, text) {
  const match = run(re, text);
  return match === null ? text : cut(text, 0, match.index) + cut(text, match.index + match[0].length);
}

/** The last item of a list built here, taken off it by index. @template T @param {T[]} list @returns {T | undefined} */
function takeLast(list) {
  if (list.length === 0) return undefined;
  const item = list[list.length - 1];
  list.length -= 1;
  return item;
}

/** @param {Attributes | undefined} pairs @param {string} name */
const attribute = (pairs, name) => pairs && has(pairs.values, name) ? pairs.values[name] : undefined;

/** @param {string} source @param {boolean} xml @returns {Attributes | undefined} */
function attributes(source, xml) {
  const attr = pattern(ATTRIBUTE, 'gy');
  const attrs = /** @type {Attributes} */ ({ __proto__: null, names: [], values: { __proto__: null } });
  source = trimmedEnd(source);
  while (attr.lastIndex < source.length) {
    const match = run(attr, source);
    if (!match) return;
    const name = match[1], double = match[2], single = match[3], bare = match[4];
    const key = lowered(name);
    const raw = double ?? single ?? bare ?? '';
    const value = decode(raw);
    if (has(attrs.values, key) || (xml && (double === undefined && single === undefined ||
      matches(ANGLE_OR_DASHES, raw) || matches(BAD_ENTITY, raw) || matches(XML_CHAR, value) ||
      !matches(ATTR_NAME, key) || matches(HANDLER, key)))) return;
    append(attrs.names, key);
    put(attrs.values, key, value);
  }
  return attrs;
}

/** @param {string} css */
function unsafeCssUrl(css) {
  const url = pattern(CSS_URL, 'gi');
  for (let match = run(url, css); match !== null; match = run(url, css)) {
    if (!safeUrl(match[1] ?? match[2] ?? match[3])) return true;
  }
  return false;
}

/** Audit literal markup and URLs. Finding paths give UTF-16 offsets.
 * @param {unknown} input @param {{ surface?: 'email' | 'mail' }} [options]
 */
export function auditVmlFallback(input, options = undefined) {
  emailSurface(option(readOptions(options), 'surface', 'email'));
  const html = typeof input === 'string' ? input : '';
  /** @type {Finding[]} */
  const findings = [];
  /** @param {string} code @param {number} at @param {string} message */
  const report = (code, at, message) => append(findings, { code, path: `html[${at}]`, message });
  /** @param {number} at */
  const mismatch = (at) => report('mso-conditional', at, 'Mismatched MSO conditional');
  /** @param {number} at */
  const missing = (at) => report('vml-fallback', at, 'Missing paired VML and HTML fallback');
  const token = pattern(TOKEN, 'giy');
  /** @type {{ name: string, at: number, href: string | undefined, key: string | undefined }[]} */
  const shapes = [], vml = [];
  /** @type {{ at: number, end: number, used: boolean }[]} */ const blocks = [];
  /** @type {{ name: string, at: number }[]} */ const containers = [];
  const links = newMap();
  /** @type {{ key: string, revealed: boolean } | undefined} */ let gate;
  /** @type {{ href: string | undefined, content: boolean } | undefined} */ let link;
  while (token.lastIndex < html.length) {
    const at = token.lastIndex;
    const match = run(token, html);
    if (!match) {
      if (gate || opensAt(html, '<!', at)) mismatch(at);
      report('vml-markup', at, 'Incomplete markup');
      break;
    }
    const groups = /** @type {Record<string, string | undefined>} */ (match.groups);
    const condition = groups.condition, revealed = groups.revealed, end = groups.end, endif = groups.endif;
    const comment = groups.comment, open = groups.open, close = groups.close, attrs = groups.attrs;
    const text = groups.text;
    const visible = !gate || gate.revealed;
    if (condition !== undefined) {
      const key = substitute(SPACES, lowered(trimmed(condition)), () => ' ');
      if (gate || !matches(revealed ? REVEALED : HIDDEN, key)) mismatch(at);
      gate = { key, revealed: Boolean(revealed) };
    } else if (endif) {
      if (!gate || gate.revealed !== Boolean(end)) mismatch(at);
      gate = undefined;
    } else if (comment !== undefined) {
      if (!visible || matches(CONDITIONAL, comment)) mismatch(at);
    } else if (open) {
      const name = lowered(open), markup = /** @type {string} */ (attrs);
      const xml = matches(XML_NAME, name);
      const tail = xml ? XML_TAIL : HTML_TAIL;
      const pairs = attributes(strip(tail, markup), xml);
      if (!pairs) report(xml ? 'vml-attributes' : 'vml-markup', at, 'Invalid attributes');
      if (!visible && matches(HIDDEN_END, markup)) mismatch(at);
      for (let i = 0; pairs && i < pairs.names.length; i++) {
        const key = pairs.names[i], value = pairs.values[key];
        if (matches(URL_ATTR, key) && !safeUrl(value) || key === 'style' && unsafeCssUrl(value)) {
          report('vml-url', at, 'Unsafe URL');
        }
      }
      if (xml) {
        if (visible) mismatch(at);
        if (!matches(tail, markup)) append(vml, { name, at, href: attribute(pairs, 'href'), key: gate?.key });
      } else if (matches(RAW_TEXT, name)) {
        const stop = pattern(`</${name}\\s*>`, 'gi');
        stop.lastIndex = token.lastIndex;
        const rawEnd = run(stop, html);
        if (!rawEnd) { report('vml-markup', at, 'Missing end tag'); break; }
        const raw = cut(html, token.lastIndex, rawEnd.index);
        if (!visible && matches(RAW_HIDDEN, raw)) mismatch(at);
        if (name === 'style' && unsafeCssUrl(raw)) report('vml-url', at, 'Unsafe stylesheet URL');
        token.lastIndex = stop.lastIndex;
      } else if (visible) {
        if (matches(HTML_BLOCK, name)) append(containers, { name, at });
        if (name === 'a') link = { href: attribute(pairs, 'href'), content: false };
        if (link && name === 'img' && pairs && has(pairs.values, 'src')) link.content = true;
      }
    } else if (close !== undefined && matches(XML_CLOSE, close)) {
      const shape = takeLast(vml);
      if (!shape || shape.name !== lowered(close) || visible || gate?.key !== shape.key) {
        report('vml-markup', at, 'Mismatched VML end tag');
      } else if (matches(SHAPE, shape.name)) append(shapes, shape);
    } else if (visible && matches(HTML_BLOCK, close ?? '')) {
      const block = takeLast(containers);
      if (block?.name === lowered(/** @type {string} */ (close))) {
        append(blocks, { at: block.at, end: at, used: false });
      }
    } else if (link && visible) {
      if (text !== undefined && trimmed(text)) link.content = true;
      if (close !== undefined && lowered(close) === 'a') {
        if (link.href && link.content) mapPut(links, link.href, (mapAt(links, link.href) ?? 0) + 1);
        link = undefined;
      }
    }
    if (!visible && text && matches(TEXT_HIDDEN, text)) mismatch(at);
  }
  if (gate) mismatch(html.length);
  if (vml.length) report('vml-markup', vml[0].at, 'Missing VML end tag');
  if (!shapes.length) missing(0);
  for (let s = 0; s < shapes.length; s++) {
    const { name, at, href } = shapes[s];
    if (name === 'v:rect') {
      let index = -1;
      for (let b = 0; index < 0 && b < blocks.length; b++) {
        if (!blocks[b].used && (blocks[b].at > at || blocks[b].end < at)) index = b;
      }
      if (index < 0) missing(at);
      else blocks[index].used = true;
    } else {
      const count = /** @type {number | undefined} */ (mapAt(links, href));
      if (!count) missing(at);
      else mapPut(links, href, count - 1);
    }
  }
  return { ok: findings.length === 0, surface: 'email', findings };
}
