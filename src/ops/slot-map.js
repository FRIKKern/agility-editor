import { fieldPath, resolveBlockValue } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { MAIL_STACK_WIDTH_PX } from './mail-compat.js';
import { OpRefused } from './place.js';
import { renderTuiArt } from './tui-art.js';

/** @typedef {'web' | 'mail' | 'tui'} Surface */
const MODES = { title: ['text'], body: ['text', 'rich', 'value'], media: ['media'], caption: ['text'],
  action: ['link'], badge: ['text', 'value'], items: [] };
const SLOTS = Object.keys(MODES);
const ORDER = ['caption', ...SLOTS.filter((name) => name !== 'caption')];
const MEDIA = new Set(['image', 'figure', 'media', 'video', 'audio', 'embed']);
const LINKS = new Set(['action', 'link', 'button']);
const ASSETS = ['src', 'alt', 'poster', 'width', 'height', 'sources', 'pixels', 'focalBand', 'animated'];
const MEDIA_KEYS = ['id', 'type', 'caption', ...ASSETS];
const SEGMENTS = new Intl.Segmenter('und', { granularity: 'grapheme' });
const ASCII = /^[ -~]*$/;
const visible = (value) => typeof value === 'string' && /[^\s\p{C}\p{Mark}]/u.test(value);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const pick = (data, keys) => Object.fromEntries(keys.filter((key) => Object.hasOwn(data, key))
  .map((key) => [key, data[key]]));

/** @returns {never} */
function refuse(code, path, message) {
  throw new OpRefused(code, message, [{ code, path, message }]);
}

const snapshot = (value, path) => copyData(value, path, (at, message) => refuse('slot-data', at, message));

/** @returns {any} */
function record(value, path, keys = undefined) {
  if (!isDataRecord(value)) refuse('slot-shape', path, 'Expected record');
  const unknown = keys && Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) refuse('slot-unmapped', `${path}.${unknown}`, 'Unmapped entry');
  return value;
}

function legacy(block, path) {
  const { type, text, content, heading, label, child, href = content } = block;
  if (type === 'heading') return { title: heading ?? text ?? content };
  if (LINKS.has(type)) return href !== undefined || label != null || text != null
    ? { action: { href, label: label ?? text } } : {};
  if (MEDIA.has(type)) {
    const raw = child ?? content ?? {};
    const media = { ...pick(block, ASSETS), ...(typeof raw === 'string' ? { src: raw } : record(raw, path)) };
    return Object.keys(media).length ? { media: { type, ...media } } : {};
  }
  return { title: heading, [type === 'badge' ? 'badge' : 'body']: content ?? text };
}

function resolve(binding, slot, path, doc) {
  const { field, mode, fallback } = record(binding, path, ['field', 'mode', 'fallback']);
  if (!fieldPath(field)) refuse('binding-path', path, 'Invalid field path');
  if (!MODES[slot].length || (mode !== undefined && !MODES[slot].includes(mode)))
    refuse('binding-type', path, 'Incompatible mode');
  if (fallback !== undefined && typeof fallback !== 'string') refuse('binding-fallback', path, 'Expected text');
  const live = resolveBlockValue({ id: field, type: 'slot', binding: { field } }, doc);
  if (live !== undefined && ['text', 'link'].includes(mode) && typeof live !== 'string')
    refuse('binding-value', path, 'Expected string');
  return live ?? fallback;
}

function textOf(value, path) {
  if (['string', 'boolean', 'number'].includes(typeof value)) return String(value);
  if (Array.isArray(value)) return value.map((entry, i) => textOf(entry, `${path}[${i}]`)).join('');
  const { id, type, level, ...payload } = record(value, path);
  const [key] = Object.keys(payload);
  if (Object.keys(payload).length !== 1 || !['text', 'content', 'value', 'blocks'].includes(key))
    refuse('slot-text', path, 'Invalid text');
  if (key !== 'blocks') return textOf(payload[key], path);
  if (!Array.isArray(payload.blocks)) refuse('slot-text', path, 'Expected a block list');
  return payload.blocks.map((part) => textOf(part, path)).join('\n');
}

function linesFor(text, cols, ascii = false) {
  return text.split(/\r\n|[\r\n\u2028\u2029]/u).flatMap((line) => {
    const lines = [''];
    let used = 0;
    for (const { segment } of SEGMENTS.segment(line)) {
      const cells = ASCII.test(segment) ? segment.length : 2 * [...segment].length;
      const escape = (ascii && !ASCII.test(segment)) || /[\p{Cc}\p{Bidi_Control}]/u.test(segment) || cells > cols;
      const printable = escape ? segment.replace(/[^ -~]/gu, (char) => `\\u{${char.codePointAt(0).toString(16)}}`)
        : segment;
      for (const part of escape ? printable : [printable]) {
        const width = escape ? 1 : cells;
        if (used + width > cols) { lines.push(''); used = 0; }
        lines[lines.length - 1] += part;
        used += width;
      }
    }
    return lines;
  });
}

function url(value, path, kind = '') {
  const plain = typeof value === 'string' && value && !/[\s\\\p{Cc}\p{Bidi_Control}]/u.test(value);
  if (plain && !value.startsWith('//') && (!/^[^/?#]*:/.test(value) ||
    (/^https?:\/\//i.test(value) && URL.canParse(value)) ||
    (kind === 'link' && /^(?:mailto|tel):[^:]/i.test(value) && URL.canParse(value)) ||
    (kind === 'image' && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[\w+/]+={0,2}$/i.test(value)))) return value;
  return refuse('slot-url', path, 'Unsafe destination');
}

function actionFor(value, path, { surface, cols }) {
  const { href: link, label = link } = typeof value === 'string' ? { href: value }
    : record(value, path, ['id', 'type', 'href', 'label', 'priority', 'style', 'size']);
  const href = url(link, `${path}.href`, 'link');
  if (!visible(label)) refuse('slot-action', path, 'Missing label');
  if (surface === 'tui') return { kind: 'text', lines: linesFor(`${label}\n${href}`, cols) };
  return { kind: surface === 'web' ? 'interactive-link' : 'link', href, label };
}

function mediaFor(value, path, { surface, cols, rows, halfBlocks }, caption) {
  const data = typeof value === 'string' ? { src: value } : record(value, path, MEDIA_KEYS);
  const { type = 'image', src, poster, width, sources = [], animated, pixels, focalBand } = data;
  if (!MEDIA.has(type)) refuse('slot-media', path, 'Unknown media');
  const image = ['figure', 'media', 'image'].includes(type);
  if (src !== undefined) url(src, `${path}.src`, image ? 'image' : '');
  if (poster !== undefined) url(poster, `${path}.poster`, 'image');
  if ([width, data.height].some((n) => n !== undefined && !positive(n)) ||
    !Array.isArray(sources) || (!image && sources.length))
    refuse('slot-media', path, 'Invalid media');
  const variants = sources.map((entry, i) => {
    const at = `${path}.sources[${i}]`;
    const { src, width } = record(entry, at, ['src', 'width']);
    if (!positive(width) || url(src, at).includes(',')) refuse('slot-media', at, 'Invalid variant');
    return { src, width };
  }).sort((a, b) => a.width - b.width);
  if (variants.some((v, i) => v.width === variants[i - 1]?.width)) refuse('slot-media', path, 'Duplicate width');
  const note = data.caption === undefined ? undefined : textOf(data.caption, path);
  const alt = data.alt ?? (note || caption);
  if (!visible(alt)) refuse('slot-alt', `${path}.alt`, 'Missing alt text');
  const common = { type, alt, caption: note };
  if (surface === 'tui') {
    const fallback = { ...common, kind: 'ascii-alt', lines: linesFor(`[${alt}]`, cols, true),
      captionLines: linesFor(note ?? '', cols) };
    const art = halfBlocks && renderTuiArt({ pixels, focalBand, fallback }, { cols, rows });
    return art && art.kind === 'art' ? { ...art, kind: 'half-block' } : fallback;
  }
  if (surface === 'mail') {
    const still = [poster, ...(image && !animated ? [src] : [])].find((s) => s && !/^data:|\.gif(?:[?#]|$)/i.test(s));
    const maxWidthPx = Math.min(width ?? MAIL_STACK_WIDTH_PX, MAIL_STACK_WIDTH_PX);
    return still ? { ...common, kind: 'static-image', src: still, maxWidthPx } : { ...common, kind: 'alt-text' };
  }
  const webSrc = src ?? variants[0]?.src ?? (image ? poster : undefined);
  if (!webSrc) return { ...common, kind: 'alt-text' };
  if (type === 'embed') return { ...common, kind: 'interactive-link', href: webSrc };
  return { ...common, kind: image ? 'responsive-image' : 'media-player', src: webSrc,
    ...pick(data, ['width', 'height', 'poster']),
    ...(image ? { sources: variants } : { controls: true }) };
}

function project(block, path, context) {
  block = record(block, path);
  const { id, type, binding: root } = block;
  const authored = block.slots === undefined ? {} : record(block.slots, `${path}.slots`, SLOTS);
  const values = { ...legacy(block, path), ...pick(block, SLOTS), ...authored };
  const target = MEDIA.has(type) || root?.mode === 'media' ? 'media'
    : LINKS.has(type) || root?.mode === 'link' ? 'action'
      : ['heading', 'hero'].includes(type) ? 'title' : type === 'badge' ? 'badge' : 'body';
  const refs = [block.boundFieldRefs ?? [], block.intent?.boundFieldRefs ?? []].flat();
  if (refs.some((field) => !fieldPath(field))) refuse('binding-path', path, 'Invalid field refs');
  const fieldRefs = new Set(refs);
  const slots = {};
  for (const name of ORDER) {
    const at = `${path}.slots.${name}`;
    if (Object.hasOwn(authored, name) && Object.hasOwn(block, name)) refuse('slot-conflict', at, 'Duplicate slot');
    const source = values[name];
    const { binding: inline, ...data } = isDataRecord(source) ? source : {};
    const outer = name === target ? root : undefined;
    if (inline !== undefined && outer !== undefined) refuse('slot-conflict', at, 'Duplicate attachment');
    const binding = inline === undefined ? outer : inline;
    if (source === undefined && binding === undefined) continue;
    const live = binding === undefined ? undefined : resolve(binding, name, `${at}.binding`, context.doc);
    if (binding !== undefined) fieldRefs.add(binding.field);
    let value = live ?? (inline === undefined ? source : Object.keys(data).length ? data : undefined);
    if (live !== undefined) {
      if (name === 'media') value = { ...pick(record(data, at, MEDIA_KEYS), ['type', 'alt', 'caption']),
        ...(typeof live === 'string' ? { src: live } : record(live, at)) };
      else if (name === 'action') value = { ...data, href: live };
      else if (Object.keys(data).length) textOf(data, at);
    }
    if (value === undefined) refuse('binding-value', at, 'Missing fallback');
    let entry;
    if (name === 'media') entry = mediaFor(value, at, context, slots.caption?.text);
    else if (name === 'action') entry = actionFor(value, at, context);
    else if (name === 'items') {
      if (!Array.isArray(value)) refuse('slot-shape', at, 'Expected list');
      const items = value.map((item, i) => project(item, `${at}[${i}]`, context));
      for (const item of items) for (const field of item.fieldRefs) fieldRefs.add(field);
      entry = { kind: 'list', items };
    } else {
      const text = textOf(value, at);
      entry = { kind: { title: 'heading', body: 'text' }[name] ?? name, text,
        ...(context.surface === 'tui' && { lines: linesFor(text, context.cols) }) };
    }
    slots[name] = binding === undefined ? entry : { ...entry, binding };
  }
  if (!Object.keys(slots).length) refuse('slot-empty', path, 'No slots');
  return { id, type, slots: pick(slots, SLOTS), fieldRefs: [...fieldRefs].sort() };
}

/** Resolve live values, then binding fallbacks, then authored slot content.
 * @param {unknown} block @param {Surface} surface
 * @param {{ doc?: Record<string, unknown>, cols?: number, rows?: number, halfBlocks?: boolean }} [options]
 */
export function mapBlockSlots(block, surface, { doc = {}, cols = 80, rows = 24, halfBlocks = true } = {}) {
  if (!['web', 'mail', 'tui'].includes(surface)) refuse('slot-surface', 'surface', 'Unknown surface');
  if (surface === 'tui' && (!positive(cols) || !positive(rows) || typeof halfBlocks !== 'boolean'))
    refuse('slot-budget', 'options', 'Invalid budget');
  const source = record(snapshot(block, 'block'), 'block');
  if (!visible(source.id) || !visible(source.type)) refuse('slot-block', 'block', 'Invalid block');
  const result = project(source, 'block', { surface, doc: snapshot(doc, 'doc'), cols, rows, halfBlocks });
  return { surface, ...result, ...(surface === 'mail' && { cell: { maxWidthPx: MAIL_STACK_WIDTH_PX } }) };
}
