import { normalizeSurfaceId } from '../model/surface-id.js';

/** @typedef {'email' | 'mail'} Surface */
/** @typedef {{ surface?: Surface, width?: number, height?: number, fillColor?: string, textColor?: string }} Box */
/** @typedef {import('../model/types.js').Finding} Finding */

const MSO = '<!--[if mso]>';
const END = '<![endif]-->';
const HTML = '<!--[if !mso]><!-->';
const VML = 'xmlns:v="urn:schemas-microsoft-com:vml"';
const ENTITY = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;', '-': '&#45;', '\r': '&#13;' };
const XML_CHAR = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff\ufffe\uffff]/u;
const NAMES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", colon: ':', Tab: '\t', NewLine: '\n' };

function emailSurface(surface) {
  if (normalizeSurfaceId(surface) !== 'email') throw new RangeError('Expected email or mail');
}

function escape(value) {
  if (typeof value !== 'string' || XML_CHAR.test(value)) throw new TypeError('Expected XML-compatible text');
  return value.replace(/[<>&"'\r]|-(?=-)/g, (char) => ENTITY[char]);
}

/** @param {string} value */
function decode(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (name[0] !== '#') return Object.hasOwn(NAMES, name) ? NAMES[name] : entity;
    const point = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : '\0';
  });
}

const HTTP = /^https?:\/\/[^/?#]/i;
function safeUrl(value, image = false) {
  return typeof value === 'string' && (HTTP.test(value) || !image && /^mailto:[^/?#]/i.test(value)) &&
    !/[\s\\\x00-\x1f\x7f-\x9f]/u.test(value) && URL.canParse(value);
}

function urlAttribute(value, image = false) {
  if (!safeUrl(value, image)) throw new TypeError('Unsafe email URL');
  return escape(value);
}

function pixels(value, min = 1, max = 4096) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError('Pixel dimension out of range');
  return value;
}

function swatch(value) {
  if (value !== undefined && (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value))) {
    throw new TypeError('Expected a six-digit theme swatch');
  }
  return value;
}

/** Render a linked Outlook shape and HTML anchor using optional theme swatches.
 * @param {Box & { href: string, label: string, radius?: number }} options
 */
export function buildMsoButton({ surface = 'email', href, label, width = 200, height = 44, radius,
  fillColor, textColor }) {
  emailSurface(surface);
  const url = urlAttribute(href), text = escape(label);
  if (!text.trim()) throw new TypeError('Missing button label');
  const w = pixels(width), h = pixels(height);
  const maxRadius = Math.floor(Math.min(w, h) / 2);
  const r = pixels(radius === undefined ? Math.min(6, maxRadius) : radius, 0, maxRadius);
  const arc = Math.round(200 * r / Math.min(w, h));
  const fill = swatch(fillColor), ink = swatch(textColor);
  const color = ink ? `color:${ink};` : '';
  const size = `width:${w}px;height:${h}px;`;
  const paint = fill ? `background-color:${fill};border:0;` : 'border:1px solid;';
  const frame = fill ? `fillcolor="${fill}" stroked="f"` : 'filled="f"';
  return MSO + `<v:roundrect ${VML} xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}"` +
    ` style="${size}v-text-anchor:middle;" arcsize="${arc}%" ${frame}>` +
    `<w:anchorlock/><center style="${color}">${text}</center></v:roundrect>` + END + HTML +
    `<a href="${url}" style="display:inline-block;box-sizing:border-box;max-width:100%;${size}line-height:${h}px;` +
    `text-align:center;text-decoration:none;border-radius:${r}px;${paint}${color}">${text}</a><!--${END}`;
}

/** Render plain text in a VML textbox and HTML table. Heroes default to a fixed height.
 * @param {string} text @param {Box & {
 *   kind?: 'card' | 'hero' | 'container', heading?: string, backgroundUrl?: string
 * }} [options]
 */
export function wrapMsoContainer(text, { surface = 'email', kind = 'container', heading, width = 600,
  height = kind === 'hero' ? 280 : undefined, backgroundUrl, fillColor, textColor } = {}) {
  emailSurface(surface);
  if (!['card', 'hero', 'container'].includes(kind)) throw new RangeError('Unknown container kind');
  const body = escape(text);
  const title = heading === undefined ? '' : escape(heading);
  if (!body.trim() && !title.trim()) throw new TypeError('Missing container content');
  const w = pixels(width), h = height === undefined ? 0 : pixels(height);
  const src = backgroundUrl === undefined ? '' : urlAttribute(backgroundUrl, true);
  const fill = swatch(fillColor), ink = swatch(textColor);
  const size = h ? `height:${h}px;` : '';
  const frame = fill ? ` fillcolor="${fill}"` : src ? '' : ' filled="f"';
  const image = src ? `<v:fill type="frame" aspect="atleast" src="${src}"/>` : '';
  const fit = h ? '' : ' style="mso-fit-shape-to-text:true;"';
  const paint = fill ? `background-color:${fill};` : '';
  const color = ink ? `color:${ink};` : '';
  const bg = src ? ` background="${src}"` : '';
  const cover = src && 'background-position:center;background-size:cover;';
  const level = kind === 'hero' ? 1 : 2;
  const content = (title ? `<h${level}>${title}</h${level}>` : '') + (body ? `<p>${body}</p>` : '');
  return MSO + `<v:rect ${VML} stroked="f"${frame} style="width:${w}px;${size}">${image}` +
    `<v:textbox inset="0,0,0,0"${fit}><div style="${color}">${content}</div></v:textbox></v:rect>` + END + HTML +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"` +
    ` style="width:100%;max-width:${w}px;"><tr><td${bg} style="${size}${paint}${color}${cover}">` +
    `${content}</td></tr></table><!--${END}`;
}

const TOKEN = new RegExp([
  String.raw`<!--\[\s*if\b(?<condition>[^\]]*)\]>(?<revealed><!--(?:\s*--)?>)?`,
  String.raw`(?<end><!--)?<!\[\s*(?<endif>endif)\s*\]-->`,
  String.raw`<!--(?<comment>[\s\S]*?)--!?>|<!doctype\s+html\s*>`,
  String.raw`<\/(?<close>[a-z][\w:-]*)\s*>`,
  String.raw`<(?<open>[a-z][\w:-]*)(?=[\s/>])(?<attrs>(?:[^<>"']|"[^"]*"|'[^']*')*)>`,
  String.raw`(?<text>[^<]+)`,
].join('|'), 'giy');
const BAD_ENTITY = /&(?!(?:lt|gt|amp|quot|apos|#\d+|#x[\da-fA-F]+);)/;
const URL_ATTR = /^(?:(?:xlink:)?href|src|background|action|formaction|poster|cite)$/;
const HTML_BLOCK = /^(?:table|div|section|article)$/i;
const RAW_TEXT = /^(?:style|script|textarea|title)$/;

/** @param {string} source @param {boolean} xml */
function attributes(source, xml) {
  const attr = /\s+([^\s"'<>/=`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy;
  const attrs = new Map();
  source = source.trimEnd();
  while (attr.lastIndex < source.length) {
    const match = attr.exec(source);
    if (!match) return;
    const [, name, double, single, bare] = match;
    const key = name.toLowerCase();
    const raw = double ?? single ?? bare ?? '';
    const value = decode(raw);
    if (attrs.has(key) || (xml && (double === undefined && single === undefined ||
      /[<>]|--/.test(raw) || BAD_ENTITY.test(raw) || XML_CHAR.test(value) || !/^[a-z_:][\w:.-]*$/i.test(key) ||
      /^on/.test(key)))) return;
    attrs.set(key, value);
  }
  return attrs;
}

/** @param {string} css */
function unsafeCssUrl(css) {
  const url = /\burl\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()]*?))\s*\)|\burl\s*\(/gi;
  return [...css.matchAll(url)].some(([, a, b, c]) => !safeUrl(a ?? b ?? c));
}

/** Audit literal markup and URLs. Finding paths give UTF-16 offsets.
 * @param {unknown} input @param {{ surface?: Surface }} [options]
 */
export function auditVmlFallback(input, { surface = 'email' } = {}) {
  emailSurface(surface);
  const html = typeof input === 'string' ? input : '';
  /** @type {Finding[]} */
  const findings = [];
  const report = (code, at, message) => findings.push({ code, path: `html[${at}]`, message });
  const mismatch = (at) => report('mso-conditional', at, 'Mismatched MSO conditional');
  const missing = (at) => report('vml-fallback', at, 'Missing paired VML and HTML fallback');
  const token = new RegExp(TOKEN);
  const shapes = [], vml = [], blocks = [], containers = [], links = new Map();
  let gate, link;
  while (token.lastIndex < html.length) {
    const at = token.lastIndex;
    const match = token.exec(html);
    if (!match) {
      if (gate || html.startsWith('<!', at)) mismatch(at);
      report('vml-markup', at, 'Incomplete markup');
      break;
    }
    const { condition, revealed, end, endif, comment, open, close, attrs, text } = match.groups;
    const visible = !gate || gate.revealed;
    if (condition !== undefined) {
      const key = condition.trim().toLowerCase().replace(/\s+/g, ' ');
      const expected = revealed ? /^!\s*mso$/ : /^(?:mso(?: \d+)?|(?:gte?|lte?) mso \d+)$/;
      if (gate || !expected.test(key)) mismatch(at);
      gate = { key, revealed: Boolean(revealed) };
    } else if (endif) {
      if (!gate || gate.revealed !== Boolean(end)) mismatch(at);
      gate = undefined;
    } else if (comment !== undefined) {
      if (!visible || /^\s*\[\s*(?:if|endif)\b/i.test(comment)) mismatch(at);
    } else if (open) {
      const name = open.toLowerCase();
      const xml = /^(?:v|w):/.test(name);
      const tail = xml ? /\/\s*$/ : /(?<=[\s"']|^)\/\s*$/;
      const pairs = attributes(attrs.replace(tail, ''), xml);
      if (!pairs) report(xml ? 'vml-attributes' : 'vml-markup', at, 'Invalid attributes');
      if (!visible && /--!?>|<!\[endif\]/i.test(attrs)) mismatch(at);
      for (const [key, value] of pairs ?? []) {
        if (URL_ATTR.test(key) && !safeUrl(value) || key === 'style' && unsafeCssUrl(value)) {
          report('vml-url', at, 'Unsafe URL');
        }
      }
      if (xml) {
        if (visible) mismatch(at);
        if (!tail.test(attrs)) vml.push({ name, at, href: pairs?.get('href'), key: gate?.key });
      } else if (RAW_TEXT.test(name)) {
        const stop = new RegExp(`</${name}\\s*>`, 'gi');
        stop.lastIndex = token.lastIndex;
        const rawEnd = stop.exec(html);
        if (!rawEnd) { report('vml-markup', at, 'Missing end tag'); break; }
        const raw = html.slice(token.lastIndex, rawEnd.index);
        if (!visible && /--|<!\[endif\]/i.test(raw)) mismatch(at);
        if (name === 'style' && unsafeCssUrl(raw)) report('vml-url', at, 'Unsafe stylesheet URL');
        token.lastIndex = stop.lastIndex;
      } else if (visible) {
        if (HTML_BLOCK.test(name)) containers.push({ name, at });
        if (name === 'a') link = { href: pairs?.get('href'), content: false };
        if (link && name === 'img' && pairs?.has('src')) link.content = true;
      }
    } else if (/^(?:v|w):/i.test(close)) {
      const shape = vml.pop();
      if (!shape || shape.name !== close.toLowerCase() || visible || gate.key !== shape.key) {
        report('vml-markup', at, 'Mismatched VML end tag');
      } else if (/^v:(?:rect|roundrect)$/.test(shape.name)) shapes.push(shape);
    } else if (visible && HTML_BLOCK.test(close ?? '')) {
      const block = containers.pop();
      if (block?.name === close.toLowerCase()) blocks.push({ at: block.at, end: at });
    } else if (link && visible) {
      if (text?.trim()) link.content = true;
      if (close?.toLowerCase() === 'a') {
        if (link.href && link.content) links.set(link.href, (links.get(link.href) ?? 0) + 1);
        link = undefined;
      }
    }
    if (!visible && text && /--|\]>/.test(text)) mismatch(at);
  }
  if (gate) mismatch(html.length);
  if (vml.length) report('vml-markup', vml[0].at, 'Missing VML end tag');
  if (!shapes.length) missing(0);
  for (const { name, at, href } of shapes) {
    if (name === 'v:rect') {
      const index = blocks.findIndex((b) => b.at > at || b.end < at);
      if (index < 0) missing(at);
      else blocks.splice(index, 1);
    } else if (!links.get(href)) missing(at);
    else links.set(href, links.get(href) - 1);
  }
  return { ok: findings.length === 0, surface: 'email', findings };
}
