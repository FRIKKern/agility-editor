import { types } from 'node:util';

const LIMIT = 600;
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
const RAW = /^(?:script|iframe|style|title|textarea)$/;
const HTML = 'projection.html';
const META = ['title', 'preheader'];
const EMPTY = Object.create(null);
const BREAK = /^(?:br|div|p|h[1-6]|li|tr|t[dh]|table|blockquote|section|hr)$/;
const SEGMENT = /^(?!(?:__proto__|constructor|prototype)$)[A-Za-z_][\w-]*$/;
const normalize = (text) => text.normalize('NFC').replace(/\s+/gu, ' ').trim();
const linked = (label, href) => label === href ? label : `${label} (${href})`;
const ENTITIES = { __proto__: null,
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', colon: ':', tab: '\t', newline: '\n', zwnj: '\u200c',
};

function decode(text) {
  return text.replace(/&(?:#(x[\da-f]+|\d+);?|([a-z][\da-z]*);)/gi, (raw, digits, name) => {
    if (!digits) return ENTITIES[name.toLowerCase()] ?? raw;
    const point = /^x/i.test(digits) ? parseInt(digits.slice(1), 16) : Number(digits);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
  });
}

function data(value, key) {
  const slot = Object.getOwnPropertyDescriptor(value, key);
  if (!Object.hasOwn(slot, 'value')) throw new TypeError();
  return slot.value;
}

// Copy own data into null-prototype records and dense arrays.
function snapshot(value, active = new Set()) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
  if (typeof value !== 'object' || types.isProxy(value) || active.has(value)) throw new TypeError();
  const proto = Object.getPrototypeOf(value), array = Array.isArray(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) throw new TypeError();
  active.add(value);
  const keys = Reflect.ownKeys(value);
  const copy = array ? [] : Object.create(null);
  if (array && keys.length !== data(value, 'length') + 1) throw new TypeError();
  for (const [index, key] of keys.entries()) {
    if (array && key === 'length') continue;
    if (typeof key !== 'string' || (array && key !== String(index))) throw new TypeError();
    copy[key] = snapshot(data(value, key), active);
  }
  active.delete(value);
  return copy;
}

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const object = (value) => record(value) ? value : EMPTY;
const safeUrl = (url) => url && !/[\s\\\x00-\x1f\x7f-\x9f]|^\/\//.test(url)
  && (!/^[^/?#]*:/.test(url) || /^(?:https?|mailto|tel|cid):/i.test(url));
const px = (value) => /^\d*\.?\d+px$/i.test(value.trim()) ? parseFloat(value) : NaN;
const matches = (seen, want) => seen.length === want.length && want.every(([text, url], i) =>
  seen[i][0] === text && (url === undefined || seen[i][1] === url));

function widths(css, path, report) {
  const sizes = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(
    /(?:^|;)\s*((?:min-|max-)?width)\s*:\s*([^;]+?)(?:\s*!\s*important)?\s*(?=;|$)/gi,
  )].map(([, name, value]) => [name.toLowerCase(), px(value)]);
  const caps = sizes.filter(([name]) => name === 'max-width');
  const capped = caps.length && caps.every(([, size]) => size <= LIMIT);
  if (sizes.some(([name, width]) => width > LIMIT && (name !== 'width' || !capped))) report('mail-width', path);
}

function attributes(tag, raw, at, report) {
  const attrs = new Map();
  const attr = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy;
  while (!/^\s*\/?$/.test(raw.slice(attr.lastIndex))) {
    const match = attr.exec(raw);
    if (!match || attrs.has(match[1].toLowerCase())) { report('mail-markup', at); break; }
    const name = match[1].toLowerCase();
    const value = decode(match[2] ?? match[3] ?? match[4] ?? '');
    attrs.set(name, value);
    if (name.startsWith('on')) report('mail-event', at);
    if (/^(?:href|src|xlink:href|action|formaction|background|poster)$/.test(name) && !safeUrl(value))
      report('mail-url', at);
    if (name === 'width' && !value.trimEnd().endsWith('%') && parseFloat(value) > LIMIT) report('mail-width', at);
    if (name === 'style') widths(value, at, report);
  }
  if (/^(?:script|form|iframe)$/.test(tag) || tag === 'link' && /\bstylesheet\b/i.test(attrs.get('rel')))
    report('mail-element', at);
  if (tag === 'img' && !attrs.has('alt')) report('mail-alt', at);
  return attrs;
}

function markup(html, report, base = 0) {
  const root = { tag: '', attrs: new Map(), children: [] };
  const stack = [root];
  const start = String.raw`<!--([\s\S]*?)-->|<!doctype\s+html\s*>|<(/?)([a-z][\w:-]*)(?=[\s/>])`;
  const token = new RegExp(start + `((?:[^<>"']|"[^"]*"|'[^']*')*)>|([^<]+)`, 'giy');
  while (token.lastIndex < html.length) {
    const path = `${HTML}[${base + token.lastIndex}]`;
    const match = token.exec(html);
    if (!match) { report('mail-markup', path); break; }
    const [, comment, closing, name, raw, text] = match;
    const parent = stack.at(-1);
    const tag = name?.toLowerCase();
    if (comment !== undefined) {
      const guard = /^\s*\[if\b[^\]]*\]>([\s\S]*)<!\[endif\]\s*$/i.exec(comment);
      if (guard && !base) markup(guard[1], report, match.index + match[0].indexOf(']>') + 2);
    } else if (text !== undefined) parent.children.push(decode(text));
    else if (closing) {
      if (parent.tag === tag) stack.pop();
      else if (!base) report('mail-markup', path);
    } else if (tag) {
      const attrs = attributes(tag, raw, path, report);
      const part = { tag, attrs, children: [] };
      parent.children.push(part);
      if (RAW.test(tag)) {
        const end = new RegExp(`</${tag}\\s*>`, 'gi');
        end.lastIndex = token.lastIndex;
        const close = end.exec(html);
        if (!close) { report('mail-markup', path); break; }
        const body = html.slice(token.lastIndex, close.index);
        if (tag === 'title') part.children.push(decode(body));
        if (tag === 'style') for (const [, css] of body.matchAll(/{([^{}]*)}/g)) widths(css, path, report);
        token.lastIndex = end.lastIndex;
      } else if (!VOID.test(tag) && !(tag.includes(':') && raw.trimEnd().endsWith('/'))) stack.push(part);
    }
  }
  if (!base && stack.length > 1) report('mail-markup');
  return root;
}

function rendered(part, seen) {
  if (typeof part === 'string') return part;
  const { tag, attrs, children } = part;
  const content = () => children.map((child) => rendered(child, seen)).join('');
  if (tag === 'title') { seen.title.push(normalize(content())); return ''; }
  if (attrs.has('data-preheader') || /(?:^|\s)preheader(?:\s|$)/i.test(attrs.get('class') ?? attrs.get('id'))) {
    seen.preheader.push(normalize(content())); return '';
  }
  if (/^(?:style|script|iframe|textarea|template)$/.test(tag) || attrs.has('hidden') ||
    attrs.get('aria-hidden')?.toLowerCase() === 'true' ||
    /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attrs.get('style') ?? '')) return '';
  if (tag === 'img') {
    const alt = normalize(attrs.get('alt') ?? '');
    if (alt) seen.images.push([alt, attrs.get('src') ?? '']);
    return ` ${alt} `;
  }
  const value = content();
  if (tag === 'a' && attrs.has('href')) {
    const label = normalize(value), href = attrs.get('href');
    seen.links.push([label, href]);
    return linked(label, href);
  }
  if (tag === 'head') return '';
  return BREAK.test(tag) ? ` ${value} ` : value;
}

function authored(node, want, role = '') {
  const render = (child) => authored(child, want);
  const join = (...values) => values.map(render).join(' ');
  if (Array.isArray(node)) return node.map(render).join('');
  if (!record(node)) return node == null ? '' : String(node);
  role ||= node.type ?? node.kind;
  const { field, fallback } = object(node.binding);
  let bound;
  if (node.binding !== undefined) {
    const path = typeof field === 'string' ? field.split('.') : [];
    if (!path.length || !path.every((key) => SEGMENT.test(key))) want.invalid = true;
    else bound = path.reduce((value, key) => object(value)[key], want.fields) ?? fallback;
  }
  const slots = object(node.slots);
  const body = node.text ?? node.value ?? node.inline ?? node.runs ?? node.children ?? node.content;
  const copy = bound ?? node.heading;
  if (['action', 'button', 'link'].includes(role)) {
    const label = normalize(render(node.label ?? body)), href = bound ?? node.href ?? object(node.attrs).href;
    if (typeof href !== 'string' || !label || !safeUrl(href)) { want.invalid = true; return ''; }
    want.links.push([label, href]);
    return linked(label, href);
  }
  if (role === 'image' || role === 'figure') {
    const media = object(bound), data = object(node.child ?? node.content);
    const alt = normalize(render(media.alt ?? node.alt ?? data.alt));
    const src = (typeof bound === 'string' ? bound : media.src) ?? node.src ?? data.src;
    if (!alt && node.decorative !== true) want.invalid = true;
    if (alt && src != null) want.images.push([alt, bound === undefined ? undefined : src]);
    return join(alt, node.caption ?? data.caption);
  }
  if (role === 'cards' && Array.isArray(node.items))
    return node.items.map((item) => authored(item, want, 'card')).join(' ');
  if (['card', 'hero', 'cards'].includes(role)) {
    const media = node.media ?? slots.media, action = node.action ?? slots.action;
    return [join(copy ?? node.title ?? slots.title, body ?? node.body ?? slots.body),
      media && authored(media, want, 'image'), action && authored(action, want, 'action')].join(' ');
  }
  if (Array.isArray(node.blocks)) return node.blocks.map(render).join(' ');
  return join(role === 'callout' ? node.title : undefined, copy ?? body ?? slots.body ?? node.label, node.attribution);
}

/**
 * Audit { source, projection: { surface, html, plainText } }.
 * Source has blocks or sections and optional fields, title and preheader.
 * Title/preheader lead plain text and use title/data-preheader in HTML.
 */
export function verifyMailParity(evidence) {
  const failures = [];
  const report = (code, path = HTML) => failures.push(Object.freeze({ code, path, severity: 'blocking' }));
  let input;
  try { input = snapshot(evidence); } catch { report('invalid-evidence', 'evidence'); }
  const { source, projection } = object(input), doc = object(source);
  const { surface, html, plainText } = object(projection);
  if (surface !== 'email' && surface !== 'mail') report('mail-surface', 'projection.surface');
  const want = { fields: doc.fields, links: [], images: [] };
  const blocks = doc.blocks ?? doc.sections;
  let body = '';
  if (Array.isArray(blocks) && blocks.every(record)) {
    try { body = normalize(blocks.map((block) => authored(block, want)).join(' ')); }
    catch { want.invalid = true; }
  }
  if (!body || want.invalid || doc.fields !== undefined && !record(doc.fields)) report('invalid-source', 'source');
  const meta = META.map((key) => {
    const copy = doc[key] ?? '';
    if (typeof copy === 'string') return normalize(copy);
    report('invalid-source', `source.${key}`); return '';
  });
  if (typeof html !== 'string' || !html.trim()) report('missing-html');
  else {
    const seen = { title: [], preheader: [], images: [], links: [] };
    let text;
    try { text = normalize(rendered(markup(html, report), seen)); } catch { report('mail-markup'); }
    for (const [i, key] of META.entries())
      if (meta[i] && (seen[key].length !== 1 || seen[key][0] !== meta[i])) report(`mail-${key}`);
    if (text !== body) report('mail-reading-order');
    if (!matches(seen.links, want.links)) report('mail-cta');
    if (!matches(seen.images, want.images)) report('mail-alt');
  }
  if (typeof plainText !== 'string' || normalize(plainText) !== [...meta, body].filter(Boolean).join(' '))
    report('mail-plain-text', 'projection.plainText');
  const status = failures.length ? 'fail' : 'pass';
  return Object.freeze({ surface: 'email', status, failures: Object.freeze(failures) });
}
