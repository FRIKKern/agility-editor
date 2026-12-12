import { fieldPath } from '../model/binding.js';
import { normalizeSurfaceId } from '../model/surface-id.js';

/** @typedef {Record<string, any>} Data */
/** @typedef {Readonly<{ number: number, url: string }>} Footnote */
/** @typedef {{ surface?: 'mail' | 'email', newline?: 'lf' | 'crlf' | 'LF' | 'CRLF' | '\n' | '\r\n',
 *   preheader?: string }} Options */

const WIDTH = 72;
const LINK_TYPES = new Set(['cta', 'action', 'button', 'link']);
const LIST_TYPES = new Set(['list', 'ordered-list', 'orderedList', 'bullet-list', 'bulletList']);
const EMPTY = Object.freeze(Object.create(null));

/** @param {unknown} value @returns {value is Data} */
function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @param {object} owner @param {string | number} key @param {string} path */
function ownData(owner, key, path) {
  const property = Object.getOwnPropertyDescriptor(owner, key);
  if (!property || !Object.hasOwn(property, 'value') || (key !== 'length' && !property.enumerable))
    throw new TypeError(`${path}: expected an own data property`);
  return property.value;
}

/** Validate before rendering and detach records from their prototypes.
 * @param {unknown} value @param {string} path @param {Set<object>} [active] @returns {any}
 */
function snapshot(value, path, active = new Set()) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
  const array = Array.isArray(value);
  if (!(array ? Object.getPrototypeOf(value) === Array.prototype : isRecord(value)))
    throw new TypeError(`${path}: expected plain data`);
  const source = /** @type {object} */ (value);
  if (active.has(source)) throw new TypeError(`${path}: cyclic data`);
  active.add(source);
  const keys = Reflect.ownKeys(source);
  if (array) {
    const length = ownData(source, 'length', path);
    if (keys.length !== length + 1) throw new TypeError(`${path}: expected a dense array`);
    const copy = [];
    for (let index = 0; index < length; index++) {
      const at = `${path}[${index}]`;
      copy.push(snapshot(ownData(source, index, at), at, active));
    }
    active.delete(source);
    return copy;
  }
  const copy = Object.create(null);
  for (const key of keys) {
    if (typeof key !== 'string') throw new TypeError(`${path}: expected string keys`);
    const at = `${path}.${key}`;
    copy[key] = snapshot(ownData(source, key, at), at, active);
  }
  active.delete(source);
  return copy;
}

const record = (value) => isRecord(value) ? value : EMPTY;
const compact = (parts, separator = '\n') => parts.map((part) => part.trim()).filter(Boolean).join(separator);

/** @param {string} value */
function clean(value) {
  return value.replace(/[\ud800-\udfff]/gu, '\ufffd').replace(/\r\n?|[\u0085\u2028\u2029]/gu, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/gu, ' ');
}

/** @param {unknown} value @returns {string | undefined} */
function urlKey(value) {
  if (typeof value !== 'string' || /[\s\\<>\x22\p{Cc}\p{Cf}\ud800-\udfff]/u.test(value)
    || /%(?![\da-f]{2})|%(?:[01][\da-f]|7f)/i.test(value)) return;
  if (!/^(?:https?:\/\/[^/?#]|mailto:[^:/?#])/i.test(value) || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.username || url.password || (url.protocol === 'mailto:' && value.includes('#'))) return;
  return url.href;
}

/** Wrap at whitespace and split overlong words on Unicode code point boundaries. Keep list and quote indentation.
 * @param {string} text @returns {string[]}
 */
function wrapLine(text) {
  const [prefix, quote] = /^((?:> )*) *(?:(?:-|\d+\.|\[\d+\]) )?/.exec(text);
  const lead = prefix.length < WIDTH ? prefix : '';
  const next = lead ? quote + ' '.repeat(lead.length - quote.length) : '';
  const words = text.slice(lead.length).match(/\S+/gu);
  if (!words) return [lead.trimEnd()];
  const lines = [];
  let line = lead, columns = lead.length;
  for (const word of words) {
    const points = [...word];
    if (columns > lead.length) {
      if (columns + 1 + points.length <= WIDTH) {
        line += ` ${word}`;
        columns += 1 + points.length;
        continue;
      }
      lines.push(line);
      line = next;
      columns = next.length;
    }
    let index = 0;
    while (points.length - index > WIDTH - columns) {
      const end = index + WIDTH - columns;
      lines.push(line + points.slice(index, end).join(''));
      line = next;
      columns = next.length;
      index = end;
    }
    line += points.slice(index).join('');
    columns += points.length - index;
  }
  return [...lines, line];
}

/** Render a canonical document, section or portable envelope. Use CRLF for a MIME body, or LF for local text.
 * Line count includes internal blank lines. Footnotes retain the first authored spelling of each parsed URL.
 * @param {unknown} input @param {Options} [options]
 */
export function renderMailPlainText(input, options = {}) {
  const root = snapshot(input, 'document');
  const opts = snapshot(options, 'options');
  if (!isRecord(root) || !isRecord(opts)) throw new TypeError('expected document and options records');
  const surface = normalizeSurfaceId(opts.surface === undefined ? 'email' : opts.surface);
  if (surface !== 'email') throw new RangeError('expected the Email surface');
  const newline = typeof opts.newline === 'string' ? opts.newline.toLowerCase() : opts.newline;
  if (newline !== undefined && !['lf', 'crlf', '\n', '\r\n'].includes(newline))
    throw new RangeError('expected LF or CRLF newlines');

  const envelope = typeof root.version === 'number' && isRecord(root.doc);
  const doc = envelope ? root.doc : root;
  const fields = envelope ? root.values : doc.fields ?? doc.doc;
  const blocks = doc.blocks ?? doc.sections;
  if (!Array.isArray(blocks)) throw new TypeError('document: expected blocks or sections');
  if (fields !== undefined && !isRecord(fields)) throw new TypeError('document: expected a field values record');
  const profiles = record(doc.surfaces ?? root.surfaces);
  const profile = record(profiles.email ?? profiles.mail);
  const preheader = opts.preheader ?? doc.preheader ?? profile.preheader ?? fields?.preheader;
  const active = new Set();
  /** @type {Map<string, Footnote>} */ const links = new Map();

  /** @param {string} label @param {unknown} target */
  function reference(label, target) {
    const key = urlKey(target);
    if (key === undefined) return label;
    let note = links.get(key);
    if (!note) {
      note = Object.freeze({ number: links.size + 1, url: /** @type {string} */ (target) });
      links.set(key, note);
    }
    const end = label.trimEnd().length;
    return `${end ? label.slice(0, end) + ' ' : ''}[${note.number}]${label.slice(end)}`;
  }

  /** @param {unknown} value @param {string} [as] @returns {string} */
  function render(value, as) {
    if (Array.isArray(value)) return value.map((item) => render(item)).join('');
    if (typeof value === 'string') return clean(value);
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (!isRecord(value)) return '';
    const binding = value.binding;
    if (binding === undefined) return nodeText(value, as ?? value.type);
    const path = isRecord(binding) && fieldPath(binding.field);
    if (!path) throw new TypeError('expected a safe Document Field path');
    if (active.has(binding.field)) throw new TypeError('cyclic Document Field binding');
    const live = path.reduce((current, key) => record(current)[key], fields);
    const bound = live ?? (typeof binding.fallback === 'string' ? binding.fallback : undefined);
    active.add(binding.field);
    try { return nodeText(value, as ?? value.type, bound); } finally { active.delete(binding.field); }
  }

  /** @param {Data} node @param {string} type @param {unknown} [bound] @returns {string} */
  function nodeText(node, type, bound) {
    const { content, text, slots } = node;
    const inline = text ?? node.value ?? node.inline ?? node.runs ?? node.children ?? content;
    const attrs = record(node.attrs);
    if (LINK_TYPES.has(type)) {
      const href = node.href ?? node.url ?? attrs.href;
      const implicit = href == null && typeof content === 'string' && /^(?:[a-z][\w+.-]*:|[./?#])/i.test(content.trim())
        ? content : undefined;
      return reference(render(node.label ?? (implicit === undefined ? inline : text)), bound ?? href ?? implicit);
    }
    if (type === 'image' || type === 'figure') {
      const media = record(bound), child = record(node.child), data = record(content), fallback = record(node.fallback);
      return compact([render(media.alt ?? node.alt ?? data.alt ?? child.alt ?? fallback.alt),
        render(node.caption ?? media.caption ?? data.caption ?? child.caption ?? fallback.caption)]);
    }
    if (LIST_TYPES.has(type)) {
      const items = bound ?? node.items ?? node.blocks ?? content;
      if (!Array.isArray(items)) return render(items);
      const ordered = node.ordered === true || type === 'ordered-list' || type === 'orderedList';
      const start = Number.isSafeInteger(attrs.start) && attrs.start > 0 ? attrs.start : 1;
      return items.map((item, index) => {
        const text = render(item).trim();
        const marker = ordered ? `${BigInt(start) + BigInt(index)}. ` : '- ';
        return text ? marker + text.replace(/\n/g, `\n${' '.repeat(marker.length)}`) : '';
      }).filter(Boolean).join('\n');
    }
    if (type === 'cards' && Array.isArray(node.items))
      return compact(node.items.map((item) => render(item, 'card')), '\n\n');
    if (type === 'card' || type === 'hero' || isRecord(slots)) {
      const slot = record(slots);
      return compact([render(bound ?? node.heading ?? node.title ?? slot.title),
        render(text ?? node.body ?? content ?? slot.body),
        render(node.media ?? slot.media, 'image'), render(node.action ?? slot.action, 'cta')]);
    }
    if (type === 'divider') return '-'.repeat(3);
    if (type === 'quote') {
      const quote = compact([render(bound ?? inline), render(node.attribution)]);
      return quote ? quote.replace(/^/gm, '> ') : '';
    }
    const item = type === 'list-item' || type === 'listItem';
    const children = node.blocks ?? node.sections ?? (type === 'doc' || item ? content : undefined);
    if (bound == null && Array.isArray(children)) {
      const heading = type === 'section' || type === undefined ? render(node.title) : '';
      return compact([heading, ...children.map((child) => render(child))], item ? '\n' : '\n\n');
    }
    const copy = render(bound ?? (type === 'heading' ? node.heading : undefined) ?? inline ?? node.label);
    const mark = Array.isArray(node.marks) ? node.marks.find((entry) => record(entry).type === 'link') : undefined;
    return reference(copy, node.href ?? record(mark?.attrs).href ?? mark?.href);
  }

  const title = render(doc.title ?? fields?.title);
  const preview = render(preheader);
  const body = compact([title, preview, ...blocks.map((block) => render(block))], '\n\n');
  const footnotes = Object.freeze([...links.values()]);
  const notes = footnotes.map(({ number, url }) => `[${number}] ${url}`);
  const text = compact([body, notes.length ? ['Links:', ...notes].join('\n') : ''], '\n\n');
  const lines = text ? text.split('\n').flatMap(wrapLine) : [];
  const separator = newline === 'crlf' || newline === '\r\n' ? '\r\n' : '\n';
  return Object.freeze({ surface, text: lines.join(separator), footnotes, lineCount: lines.length });
}
