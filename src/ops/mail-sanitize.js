// The mail sanitizer: what markup a message keeps. Each call reads its options once, as own data with no prototype
// (mail-sanitize-read.js), and fails closed when they cannot be read; its String, RegExp, Set, Map, Object and URL
// work runs on built-ins taken at load (mail-sanitize-text.js), so a getter, a proxy, a polluted prototype or a
// replaced built-in changes no answer. Stylesheets and style attributes are mail-sanitize-css.js.
import { fieldPath } from '../model/binding.js';
import { cssSource, declarations, stylesheet } from './mail-sanitize-css.js';
import { isList, own, readOptions, UNREAD } from './mail-sanitize-read.js';
import {
  append, apply, at, closes, cut, find, freeze, fromCodePoint, hit, holds, joined, lookup, lower, opens, put,
  parses, regExp, replaced, run, toNumber, trimmed, urlParts,
} from './mail-sanitize-text.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {(code: string, path: string, message: string) => void} Report */
/** @typedef {{ allowedLinkOrigins?: readonly string[], allowedAssetOrigins?: readonly string[] }} Options */
/** @typedef {{ __proto__?: null, links: unknown, assets: unknown }} Origins */

const hasOwn = Object.hasOwn;
const ELEMENTS = new Set((
  'html head body title meta style table caption colgroup col thead tbody tfoot tr th td ' +
  'div p span a img br hr h1 h2 h3 h4 h5 h6 strong b em i u s sub sup small ' +
  'ol ul li blockquote center font pre code wbr'
).split(' '));
const VOID = new Set('area base br col embed frame hr img input link meta param source track wbr'.split(' '));
const RAW = new Set('script iframe style title textarea xmp noembed noframes noscript'.split(' '));
const GLOBAL = /^(?:class|id|lang|dir|role|title|aria-[a-z-]+|style|align|valign)$/;
const SCOPED = new Map([
  ['a', /^href$/], ['img', /^(?:src|alt|width|height|border)$/],
  ['table', /^(?:width|height|cellpadding|cellspacing|border|bgcolor)$/], ['tr', /^bgcolor$/],
  ['td', /^(?:width|height|bgcolor|rowspan|colspan|data-block-id)$/],
  ['th', /^(?:width|height|bgcolor|rowspan|colspan|scope)$/], ['col', /^(?:span|width)$/],
  ['span', /^data-field-ref$/], ['meta', /^(?:name|content|charset)$/], ['style', /^type$/],
  ['font', /^(?:face|size|color)$/], ['body', /^bgcolor$/],
]);
const TAG = /<(\/?)([a-z][a-z0-9:-]*)(?=[\t\n\f\r />])((?:[^<>"']|"[^"]*"|'[^']*')*)>/giy;
const ATTR = /[\t\n\f\r ]+([\w:-]+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/gy;
const TAG_TAIL = /^[\t\n\f\r ]*\/?$/;
const MARKER = /<!(?:(doctype)[\t\n\f\r ]+html[\t\n\f\r ]*>|\[\s*endif\s*\](?:-->|>)?)/iy;
const MSO = /^(\[if[\t\n\f\r ]+mso[\t\n\f\r ]*\]>)([\s\S]*)(<!\[endif\])$/i;
const CONDITIONAL = /^\s*(?:<!\s*)?\[\s*(?:if|endif)\b/i;

const ENTITY = new Map([['&amp;', '&'], ['&lt;', '<'], ['&gt;', '>'], ['&quot;', '"'], ['&apos;', "'"]]);
const REFERENCES = /&(?:#[xX][\da-fA-F]+;?|#\d+;?|[a-z][a-z0-9]*;?|#)/gi;
/** @type {Record<string, string>} */
const HTML = { __proto__: null, '"': '&quot;', '<': '&lt;', '>': '&gt;' };
/** @param {string} value */
const quote = (value) => replaced(/["<>]/g, value, (char) => HTML[char[0]]);

/** The attribute's text with its references decoded, or undefined for one no mail may hold. @param {string} value */
function decodeAttribute(value) {
  let valid = true;
  const decoded = replaced(REFERENCES, value, (match) => {
    const ref = match[0], next = match.index + ref.length;
    if (!opens(ref, '&#') && !closes(ref, ';') && next < value.length && value[next] === '=') return ref;
    const named = lookup(ENTITY, ref);
    if (named !== undefined) return named;
    const tail = cut(ref, 2), digits = closes(tail, ';') ? cut(tail, 0, tail.length - 1) : tail;
    const point = hit(/^&#x/i, ref) ? toNumber(`0${digits}`) : toNumber(digits);
    if (opens(ref, '&#') && point > 0 && point <= 0x10ffff &&
      !(point >= 0x7f && point <= 0x9f) && !(point >= 0xd800 && point <= 0xdfff)) return fromCodePoint(point);
    valid = false;
    return '';
  });
  return valid ? decoded : undefined;
}

/** Whether `origin` is on `list`: any origin when there is no list, none when it is not a list.
 * @param {unknown} list @param {string} origin */
function listed(list, origin) {
  if (list === undefined) return true;
  if (!isList(list)) return false;
  for (let i = 0; i < list.length; i++) if (list[i] === origin) return true;
  return false;
}

/** A URL as a field of type url accepts one (binding.js), on the saved built-ins. @param {string} value */
const isUrl = (value) => trimmed(value) === value && !hit(/[\s\\]/, value) &&
  (hit(/^(?:\/|#|\?|\.\.?\/)/, value) || (hit(/^(?:https?:\/\/|mailto:|tel:)/i, value) && parses(value)));

/** @param {string} raw @param {boolean} link @param {Origins} origins */
function safeUrl(raw, link, origins) {
  const value = decodeAttribute(raw);
  if (!value || hit(/[\x00-\x1f\x7f-\x9f]/, value) || !isUrl(value)) return false;
  if (link && hit(/^mailto:[^/:?#]/i, value)) return true;
  if (!hit(/^https:\/\/[^/?#]/i, value)) return false;
  const url = urlParts(value);
  return !url.username && !url.password && listed(link ? origins.links : origins.assets, url.origin);
}

/** @param {string} tag @param {string} source @param {string} path @param {Origins} origins @param {Report} report */
function attributes(tag, source, path, origins, report) {
  const seen = /** @type {Record<string, true>} */ ({ __proto__: null });
  /** @type {string[]} */ const kept = [];
  for (let offset = 0; offset < source.length;) {
    if (hit(TAG_TAIL, cut(source, offset))) break;
    const attr = at(ATTR, source, offset);
    if (!attr) {
      report('mail-attribute', path, 'Malformed attributes');
      return '';
    }
    offset += attr[0].length;
    const name = lower(attr[1]), scoped = lookup(SCOPED, tag);
    let value = attr[2] ?? attr[3] ?? attr[4] ?? '';
    const attrPath = `${path}.${name}`;
    if (apply(hasOwn, undefined, [seen, name]) || !(hit(GLOBAL, name) || scoped !== undefined && hit(scoped, name)) ||
      name === 'charset' && !hit(/^utf-8$/i, value) || name === 'data-field-ref' && !fieldPath(value)) {
      report('mail-attribute', attrPath, 'Disallowed attribute');
    } else if ((name === 'href' || name === 'src') && !safeUrl(value, tag === 'a', origins)) {
      report('mail-url', attrPath, 'Disallowed URL');
    } else if (name === 'style') {
      const decoded = decodeAttribute(value);
      if (decoded === undefined) report('mail-css', attrPath, 'Invalid CSS entity');
      else if ((value = declarations(cssSource(decoded), attrPath, report)) || trimmed(decoded) === '')
        append(kept, ` ${name}="${quote(replaced(/&/g, value, () => '&amp;'))}"`);
    } else append(kept, ` ${name}="${quote(value)}"`);
    put(seen, name, true);
  }
  return joined(kept, '');
}

/** The markup a mail keeps from `source`, at `base` in the whole input. @param {string} source
 * @param {Origins} origins @param {Report} report */
function markup(source, origins, report, base = 0) {
  /** @type {string[]} */ const kept = [];
  let blocked = '';
  let depth = 0;
  for (let offset = 0; offset < source.length;) {
    const path = `html[${base + offset}]`;
    if (source[offset] !== '<') {
      const next = find(source, '<', offset);
      if (!blocked) append(kept, cut(source, offset, next < 0 ? source.length : next));
      offset = next < 0 ? source.length : next;
      continue;
    }
    if (opens(source, '<!--', offset)) {
      const end = find(source, '-->', offset + 4);
      const body = cut(source, offset + 4, end < 0 ? source.length : end);
      if (!blocked) {
        const guard = run(MSO, body);
        if (end >= 0 && !base && guard && !hit(/<!--|--!>/, guard[2])) {
          const inner = markup(guard[2], origins, report, offset + 4 + guard[1].length);
          if (hit(/<!--|--!?>/, inner)) report('mail-mso', path, 'Unsafe MSO comment boundary');
          else append(kept, `<!--${guard[1]}${inner}${guard[3]}-->`);
        } else if (hit(CONDITIONAL, body)) report('mail-mso', path, 'Invalid MSO comment');
        else if (end >= 0 && !base && !hit(/[<>]|--/, body)) append(kept, `<!--${body}-->`);
        else report('mail-markup', path, 'Invalid comment');
      }
      offset = end < 0 ? source.length : end + 3;
      continue;
    }
    const marker = at(MARKER, source, offset);
    if (marker) {
      if (!blocked && !marker[1]) report('mail-mso', path, 'Stray MSO close');
      else if (!blocked && !base) append(kept, marker[0]);
      offset += marker[0].length;
      continue;
    }
    const token = at(TAG, source, offset);
    if (!token) {
      if (!blocked) {
        report('mail-markup', path, 'Escaped malformed markup');
        append(kept, '&lt;');
      }
      offset++;
      continue;
    }
    const end = token[1], attrs = token[3], tag = lower(token[2]);
    offset += token[0].length;
    if (!end && holds(RAW, tag)) {
      const close = at(regExp(`</${tag}[\\t\\n\\f\\r ]*>`, 'gi'), source, offset);
      if (!blocked && holds(ELEMENTS, tag) && close) {
        const raw = cut(source, offset, close.index);
        const value = tag === 'style' ? stylesheet(cssSource(raw), `${path}.style`, report) : quote(raw);
        const safeAttrs = attributes(tag, attrs, path, origins, report);
        if (value || !trimmed(raw) || tag === 'title') append(kept, `<${tag}${safeAttrs}>${value}</${tag}>`);
      } else if (!blocked) report('mail-element', path, tag);
      offset = close ? close.index + close[0].length : source.length;
    } else if (blocked) {
      if (tag === blocked && end && --depth === 0) blocked = '';
      else if (tag === blocked && !end && !closes(attrs, '/')) depth++;
    } else if (!holds(ELEMENTS, tag)) {
      report('mail-element', path, tag);
      if (!end && !holds(VOID, tag) && !closes(attrs, '/')) {
        blocked = tag;
        depth = 1;
      }
    } else if (!end) append(kept, `<${tag}${attributes(tag, attrs, path, origins, report)}>`);
    else if (!holds(VOID, tag) && hit(TAG_TAIL, attrs)) append(kept, `</${tag}>`);
    else report('mail-markup', path, 'Unexpected closing tag');
  }
  return joined(kept, '');
}

/** HTTPS may be limited to canonical URL origins. Findings use source offsets. Options that cannot be read as own
 * data (a getter, a trap, a function, another prototype) keep nothing, with one `mail-options` finding.
 * @param {unknown} input @param {Options} [options]
 */
export function sanitizeMailMarkup(input, options = {}) {
  /** @type {Readonly<Finding>[]} */ const findings = [];
  /** @type {Report} */
  const report = (code, path, message) => { append(findings, freeze({ code, path, message })); };
  const read = readOptions(options, input);
  if (read === UNREAD) report('mail-options', 'options', 'Expected options as plain readable data');
  const valid = typeof input === 'string';
  if (!valid) report('mail-markup', 'html', 'Expected an HTML string');
  const kept = valid && read !== UNREAD;
  /** @type {Origins} */
  const origins = { __proto__: null, links: own(read, 'allowedLinkOrigins'), assets: own(read, 'allowedAssetOrigins') };
  const html = kept ? markup(/** @type {string} */ (input), origins, report) : '';
  const removed = kept ? findings.length : 0;
  return freeze({ html, findings: freeze(findings), removed, ok: findings.length === 0 });
}
