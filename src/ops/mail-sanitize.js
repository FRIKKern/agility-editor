import { acceptsFieldValue, fieldPath } from '../model/binding.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {(code: string, path: string, message: string) => void} Report */
/** @typedef {{ allowedLinkOrigins?: readonly string[], allowedAssetOrigins?: readonly string[] }} Options */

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
const HTML = { '"': '&quot;', '<': '&lt;', '>': '&gt;' };
const quote = (value) => value.replace(/["<>]/g, (char) => HTML[char]);

function at(pattern, source, offset) {
  pattern.lastIndex = offset;
  return pattern.exec(source);
}

function decodeAttribute(value) {
  let valid = true;
  const decoded = value.replace(REFERENCES, (ref, offset) => {
    if (!ref.startsWith('&#') && !ref.endsWith(';') && value[offset + ref.length] === '=') return ref;
    if (ENTITY.has(ref)) return ENTITY.get(ref);
    const digits = ref.slice(2).replace(/;$/, '');
    const point = /^&#x/i.test(ref) ? Number(`0${digits}`) : Number(digits);
    if (ref.startsWith('&#') && point > 0 && point <= 0x10ffff &&
      !(point >= 0x7f && point <= 0x9f) && !(point >= 0xd800 && point <= 0xdfff)) return String.fromCodePoint(point);
    valid = false;
    return '';
  });
  return valid ? decoded : undefined;
}

function safeUrl(raw, link, options) {
  const value = decodeAttribute(raw);
  if (!value || /[\x00-\x1f\x7f-\x9f]/.test(value) || !acceptsFieldValue('url', value)) return false;
  if (link && /^mailto:[^/:?#]/i.test(value)) return true;
  if (!/^https:\/\/[^/?#]/i.test(value)) return false;
  const url = new URL(value);
  const origins = link ? options?.allowedLinkOrigins : options?.allowedAssetOrigins;
  return !url.username && !url.password &&
    (origins === undefined || (Array.isArray(origins) && origins.includes(url.origin)));
}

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

const cssSource = (source) => source.replace(CSS_PART, (part) => part.startsWith('/*') ? ' ' : part);

function* cssEntries(source) {
  let start = 0;
  let depth = 0;
  for (const { 0: part, index } of source.matchAll(CSS_PART)) {
    if (part === '(') depth++;
    if (part === ')') depth = Math.max(0, depth - 1);
    if (part !== ';' || depth) continue;
    yield source.slice(start, index);
    start = index + 1;
  }
  yield source.slice(start);
}

function declarations(source, path, report) {
  const kept = [];
  for (const entry of cssEntries(source)) {
    if (!entry.trim()) continue;
    const match = /^\s*([a-z-]+)\s*:([\s\S]*)$/i.exec(entry);
    const name = match?.[1].toLowerCase();
    const raw = match?.[2].trim() ?? '';
    const important = /!important$/i.test(raw);
    const value = important ? raw.slice(0, -10).trimEnd() : raw;
    const allowed = LAYOUT.get(name)?.test(value) ?? (CSS_PROPERTIES.has(name) || BOX.test(name) || BORDER.test(name));
    if (allowed && CSS_VALUE.test(value)) {
      kept.push(`${name}: ${value}${important ? ' !important' : ''};`);
    } else report('mail-css', name ? `${path}.${name}` : path, 'Disallowed CSS declaration');
  }
  return kept.join(' ');
}

function stylesheet(source, path, report, media = true) {
  const kept = [];
  source = source.trimEnd();
  for (let offset = 0; offset < source.length;) {
    const rule = at(CSS_RULE, source, offset);
    const rulePath = `${path}[${offset}]`;
    if (!rule) {
      report('mail-css', rulePath, 'Malformed stylesheet rule');
      break;
    }
    offset += rule[0].length;
    const selector = rule[1]?.trim();
    const prefix = selector?.match(MEDIA)?.[0];
    if (media && prefix && QUERY.test(selector.slice(prefix.length))) {
      const css = stylesheet(rule[2], rulePath, report, false);
      if (css) kept.push(`${selector} { ${css} }`);
    } else if (selector && SELECTOR.test(selector) && !/[{}]/.test(rule[2])) {
      const css = declarations(rule[2], rulePath, report);
      if (css) kept.push(`${selector} { ${css} }`);
    } else report('mail-css', rulePath, 'Disallowed CSS rule');
  }
  return kept.join('\n');
}

function attributes(tag, source, path, options, report) {
  const seen = new Set();
  const kept = [];
  for (let offset = 0; offset < source.length;) {
    if (TAG_TAIL.test(source.slice(offset))) break;
    const attr = at(ATTR, source, offset);
    if (!attr) {
      report('mail-attribute', path, 'Malformed attributes');
      return '';
    }
    offset += attr[0].length;
    const name = attr[1].toLowerCase();
    let value = attr[2] ?? attr[3] ?? attr[4] ?? '';
    const attrPath = `${path}.${name}`;
    if (seen.has(name) || !(GLOBAL.test(name) || SCOPED.get(tag)?.test(name)) ||
      name === 'charset' && !/^utf-8$/i.test(value) || name === 'data-field-ref' && !fieldPath(value)) {
      report('mail-attribute', attrPath, 'Disallowed attribute');
    } else if ((name === 'href' || name === 'src') && !safeUrl(value, tag === 'a', options)) {
      report('mail-url', attrPath, 'Disallowed URL');
    } else if (name === 'style') {
      const decoded = decodeAttribute(value);
      if (decoded === undefined) report('mail-css', attrPath, 'Invalid CSS entity');
      else if ((value = declarations(cssSource(decoded), attrPath, report)) || decoded.trim() === '')
        kept.push(` ${name}="${quote(value.replace(/&/g, '&amp;'))}"`);
    } else kept.push(` ${name}="${quote(value)}"`);
    seen.add(name);
  }
  return kept.join('');
}

function markup(source, options, report, base = 0) {
  const kept = [];
  let blocked = '';
  let depth = 0;
  for (let offset = 0; offset < source.length;) {
    const path = `html[${base + offset}]`;
    if (source[offset] !== '<') {
      const next = source.indexOf('<', offset);
      if (!blocked) kept.push(source.slice(offset, next < 0 ? undefined : next));
      offset = next < 0 ? source.length : next;
      continue;
    }
    if (source.startsWith('<!--', offset)) {
      const end = source.indexOf('-->', offset + 4);
      const body = source.slice(offset + 4, end < 0 ? undefined : end);
      if (!blocked) {
        const guard = MSO.exec(body);
        if (end >= 0 && !base && guard && !/<!--|--!>/.test(guard[2])) {
          const inner = markup(guard[2], options, report, offset + 4 + guard[1].length);
          if (/<!--|--!?>/.test(inner)) report('mail-mso', path, 'Unsafe MSO comment boundary');
          else kept.push(`<!--${guard[1]}${inner}${guard[3]}-->`);
        } else if (CONDITIONAL.test(body)) report('mail-mso', path, 'Invalid MSO comment');
        else if (end >= 0 && !base && !/[<>]|--/.test(body)) kept.push(`<!--${body}-->`);
        else report('mail-markup', path, 'Invalid comment');
      }
      offset = end < 0 ? source.length : end + 3;
      continue;
    }
    const marker = at(MARKER, source, offset);
    if (marker) {
      if (!blocked && !marker[1]) report('mail-mso', path, 'Stray MSO close');
      else if (!blocked && !base) kept.push(marker[0]);
      offset += marker[0].length;
      continue;
    }
    const token = at(TAG, source, offset);
    if (!token) {
      if (!blocked) {
        report('mail-markup', path, 'Escaped malformed markup');
        kept.push('&lt;');
      }
      offset++;
      continue;
    }
    const [, end, spelling, attrs] = token;
    const tag = spelling.toLowerCase();
    offset += token[0].length;
    if (!end && RAW.has(tag)) {
      const close = at(new RegExp(`</${tag}[\\t\\n\\f\\r ]*>`, 'gi'), source, offset);
      if (!blocked && ELEMENTS.has(tag) && close) {
        const raw = source.slice(offset, close.index);
        const value = tag === 'style' ? stylesheet(cssSource(raw), `${path}.style`, report) : quote(raw);
        const safeAttrs = attributes(tag, attrs, path, options, report);
        if (value || !raw.trim() || tag === 'title') kept.push(`<${tag}${safeAttrs}>${value}</${tag}>`);
      } else if (!blocked) report('mail-element', path, tag);
      offset = close ? close.index + close[0].length : source.length;
    } else if (blocked) {
      if (tag === blocked && end && --depth === 0) blocked = '';
      else if (tag === blocked && !end && !attrs.endsWith('/')) depth++;
    } else if (!ELEMENTS.has(tag)) {
      report('mail-element', path, tag);
      if (!end && !VOID.has(tag) && !attrs.endsWith('/')) {
        blocked = tag;
        depth = 1;
      }
    } else if (!end) kept.push(`<${tag}${attributes(tag, attrs, path, options, report)}>`);
    else if (!VOID.has(tag) && TAG_TAIL.test(attrs)) kept.push(`</${tag}>`);
    else report('mail-markup', path, 'Unexpected closing tag');
  }
  return kept.join('');
}

/** HTTPS may be limited to canonical URL origins. Findings use source offsets.
 * @param {unknown} input @param {Options} [options]
 */
export function sanitizeMailMarkup(input, options = {}) {
  /** @type {Readonly<Finding>[]} */ const findings = [];
  /** @type {Report} */
  const report = (code, path, message) => { findings.push(Object.freeze({ code, path, message })); };
  const valid = typeof input === 'string';
  if (!valid) report('mail-markup', 'html', 'Expected an HTML string');
  const html = valid ? markup(input, options, report) : '';
  const removed = valid ? findings.length : 0;
  return Object.freeze({ html, findings: Object.freeze(findings), removed, ok: findings.length === 0 });
}
