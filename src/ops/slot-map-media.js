// The media and action slots behind mapBlockSlots (slot-map.js), on its copies and built-ins taken at load: every
// optional key is read as an own key, so nothing planted on Object.prototype or Array.prototype supplies one.
import { MAIL_STACK_WIDTH_PX } from './mail-compat.js';
import { renderTuiArt } from './tui-art.js';
import { apply, charge, isArray, own, push, refuse } from './slot-map-read.js';
import { holds, linesFor, matches, pick, positive, record, textOf, url, visible } from './slot-map-text.js';

/** @typedef {import('./slot-map-read.js').Reads} Reads */
/** @typedef {{ __proto__?: null, surface: string, doc: unknown, cols: number, rows: number, halfBlocks: boolean }}
 *   Context */

const indexOf = String.prototype.indexOf;
export const MEDIA = ['image', 'figure', 'media', 'video', 'audio', 'embed'];
export const LINKS = ['action', 'link', 'button'];
export const ASSETS = ['src', 'alt', 'poster', 'width', 'height', 'sources', 'pixels', 'focalBand', 'animated'];
export const MEDIA_KEYS = ['id', 'type', 'caption', ...ASSETS];
const ACTION_KEYS = ['id', 'type', 'href', 'label', 'priority', 'style', 'size'];
const IMAGES = ['figure', 'media', 'image'];
const MOVING = /^data:|\.gif(?:[?#]|$)/i;

/** @param {Reads} reads @param {unknown} value @param {string} path @param {Context} context */
export function actionFor(reads, value, path, context) {
  charge(reads);
  const data = typeof value === 'string' ? { href: value } : record(value, path, ACTION_KEYS);
  const link = own(data, 'href'), given = own(data, 'label'), label = given === undefined ? link : given;
  const href = url(link, `${path}.href`, 'link');
  if (!visible(label)) refuse('slot-action', path, 'Missing label');
  if (context.surface === 'tui') return { kind: 'text', lines: linesFor(`${label}\n${href}`, context.cols) };
  return { kind: context.surface === 'web' ? 'interactive-link' : 'link', href, label };
}

/** Variants by width, stable, each comparison counted. @param {Reads} reads
 * @param {{ src: string, width: number }[]} items */
function byWidth(reads, items) {
  /** @type {{ src: string, width: number }[]} */ let from = items;
  for (let w = 1; w < from.length; w *= 2) {
    /** @type {{ src: string, width: number }[]} */ const to = [];
    for (let s = 0; s < from.length; s += 2 * w) {
      const mid = s + w < from.length ? s + w : from.length, end = s + 2 * w < from.length ? s + 2 * w : from.length;
      for (let i = s, j = mid; i < mid || j < end;) {
        if (i < mid && j < end) charge(reads);
        push(to, i < mid && (j >= end || from[i].width - from[j].width <= 0) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}

/** @param {Reads} reads @param {unknown} value @param {string} path @param {Context} context
 * @param {unknown} caption */
export function mediaFor(reads, value, path, context, caption) {
  charge(reads);
  const { surface, cols, rows, halfBlocks } = context;
  const data = typeof value === 'string' ? { src: value } : record(value, path, MEDIA_KEYS);
  const given = own(data, 'type'), type = given === undefined ? 'image' : given;
  const src = own(data, 'src'), poster = own(data, 'poster'), width = own(data, 'width'), height = own(data, 'height');
  const listed = own(data, 'sources'), sources = listed === undefined ? [] : listed;
  const animated = own(data, 'animated'), pixels = own(data, 'pixels'), focalBand = own(data, 'focalBand');
  if (!holds(MEDIA, type)) refuse('slot-media', path, 'Unknown media');
  const image = holds(IMAGES, type);
  if (src !== undefined) url(src, `${path}.src`, image ? 'image' : '');
  if (poster !== undefined) url(poster, `${path}.poster`, 'image');
  const list = apply(isArray, undefined, [sources]) ? /** @type {unknown[]} */ (sources) : null;
  if ((width !== undefined && !positive(width)) || (height !== undefined && !positive(height)) || list === null ||
    (!image && list.length)) refuse('slot-media', path, 'Invalid media');
  /** @type {{ src: string, width: number }[]} */ const found = [];
  for (let i = 0; i < /** @type {unknown[]} */ (list).length; i += 1) {
    const at = `${path}.sources[${i}]`;
    const entry = record(/** @type {unknown[]} */ (list)[i], at, ['src', 'width']);
    const variant = own(entry, 'src'), size = own(entry, 'width');
    if (!positive(size) || apply(indexOf, url(variant, at), [',']) >= 0) refuse('slot-media', at, 'Invalid variant');
    push(found, { src: /** @type {string} */ (variant), width: size });
  }
  const variants = byWidth(reads, found);
  for (let i = 1; i < variants.length; i += 1) {
    if (variants[i].width === variants[i - 1].width) refuse('slot-media', path, 'Duplicate width');
  }
  const noted = own(data, 'caption'), note = noted === undefined ? undefined : textOf(reads, noted, path);
  const alt = own(data, 'alt') ?? (note || caption);
  if (!visible(alt)) refuse('slot-alt', `${path}.alt`, 'Missing alt text');
  const common = { type, alt, caption: note };
  if (surface === 'tui') {
    const fallback = { ...common, kind: 'ascii-alt', lines: linesFor(`[${alt}]`, cols, true),
      captionLines: linesFor(note ?? '', cols) };
    // tui-art checks the pixels and focal band it is given; they are copies here, never the caller's objects.
    // Every key renderTuiArt destructures is own, `mode` as undefined for its default, so no prototype supplies one.
    const art = halfBlocks && renderTuiArt(/** @type {never} */ ({ __proto__: null, pixels, focalBand, fallback }),
      /** @type {never} */ ({ __proto__: null, cols, rows, mode: undefined }));
    return art && own(art, 'kind') === 'art' ? { ...art, kind: 'half-block' } : fallback;
  }
  if (surface === 'mail') {
    /** @type {unknown[]} */ const candidates = [poster];
    if (image && !animated) push(candidates, src);
    let still;
    for (let i = 0; i < candidates.length && still === undefined; i += 1) {
      const option = candidates[i];
      if (option && !matches(MOVING, /** @type {string} */ (option))) still = option;
    }
    const maxWidthPx = width === undefined || /** @type {number} */ (width) > MAIL_STACK_WIDTH_PX
      ? MAIL_STACK_WIDTH_PX : width;
    return still ? { ...common, kind: 'static-image', src: still, maxWidthPx } : { ...common, kind: 'alt-text' };
  }
  const first = variants.length ? variants[0].src : undefined;
  const webSrc = src ?? first ?? (image ? poster : undefined);
  if (!webSrc) return { ...common, kind: 'alt-text' };
  if (type === 'embed') return { ...common, kind: 'interactive-link', href: webSrc };
  return { ...common, kind: image ? 'responsive-image' : 'media-player', src: webSrc,
    ...pick(data, ['width', 'height', 'poster']),
    ...(image ? { sources: variants } : { controls: true }) };
}
