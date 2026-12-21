// A terminal pane's metadata, read from copies tui-transform-read.js made: every read is a copied record's own data,
// every list item an own item, and every output value a fresh clone counted against the call's budget.
import { blockTitle } from './tui-title.js';
import {
  apply, begins, copy, field, isFinite, isRecord, SKIP, trimmed, tuple,
} from './tui-transform-read.js';

/** @import { Reads } from './tui-transform-read.js' */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').FieldBinding} Binding */
/** @typedef {{ kind: 'media', mediaType: string, src: string | null, alt: string | null, caption: unknown,
 *   aspect: unknown, crop: { fit: string | null, value: unknown }, focal: [number, number] | null }} Fallback */
/** @typedef {{ move: boolean, resize: boolean, edit: boolean, bind: boolean }} Capabilities */
/** @typedef {{ title: string, binding: Binding | null, fieldKey: string | null, fieldToken: string | null,
 *   bindingMode: Binding['mode'] | null, editable: boolean, capabilities: Capabilities,
 *   fallback: Fallback | null }} Meta */
/** @param {unknown} value @returns {Block} */
const asBlock = (value) => /** @type {Block} */ (value);

const SavedSet = Set, setHas = Set.prototype.has;
const MEDIA = new SavedSet(['figure', 'image', 'media', 'video', 'audio', 'embed']);
/** @param {unknown} value */
const isMedia = (value) => apply(setHas, MEDIA, [value]);

const text = (/** @type {unknown} */ value) => typeof value === 'string' ? value : null;
const positive = (/** @type {unknown} */ value) => typeof value === 'number' && isFinite(value) && value > 0;

/** The first of `values` that is neither null nor undefined, as `??` chains pick. @param {unknown[]} values */
function first(values) {
  for (let i = 0; i < values.length; i += 1) if (values[i] !== null && values[i] !== undefined) return values[i];
  return undefined;
}

/** The first of `values` that is a string. @param {unknown[]} values */
function firstText(values) {
  for (let i = 0; i < values.length; i += 1) {
    if (typeof values[i] === 'string') return /** @type {string} */ (values[i]);
  }
  return null;
}

/** A fresh clone of a copied value for the output, counted; what a copy leaves out is null.
 * @param {Reads} reads @param {unknown} value */
function clone(reads, value) {
  const kept = copy(reads, value);
  return kept === SKIP ? null : kept;
}

/** @param {Reads} reads @param {unknown} value @returns {[number, number] | null} */
function focalPoint(reads, value) {
  const pair = tuple(reads, value, 2);
  if (pair === null) return null;
  for (let i = 0; i < 2; i += 1) {
    const v = pair[i];
    if (typeof v !== 'number' || !isFinite(v) || v < 0 || v > 1) return null;
  }
  return [/** @type {number} */ (pair[0]), /** @type {number} */ (pair[1])];
}

/** @param {unknown} value */
const filled = (value) => typeof value === 'string' && trimmed(value) !== '';

/** As frameWords (src/model/bound-display.js) of the block with `src` set: an image's alt words, 'No image yet' for
 * one with neither a source nor words, else ''. @param {Record<string, unknown>} block @param {unknown} src */
function frameWords(block, src) {
  const type = field(block, 'type'), content = field(block, 'content'), child = field(block, 'child');
  if (type !== 'figure' && type !== 'image') return '';
  const inner = isRecord(content) ? field(content, 'src') : content;
  if (filled(src) || filled(field(child, 'src')) || filled(inner)) return '';
  const words = first([field(block, 'alt'), field(content, 'alt'), field(child, 'alt')]);
  return typeof words === 'string' && trimmed(words) ? words : 'No image yet';
}

/** @param {Reads} reads @param {Record<string, unknown>} block @param {unknown} frameFocal */
function mediaFallback(reads, block, frameFocal) {
  if (!isMedia(field(block, 'type')) && field(field(block, 'binding'), 'mode') !== 'media') return null;
  const content = field(block, 'content'), child = field(block, 'child');
  const media = [block, content, child];
  /** @type {unknown} */ let dimensions = null;
  for (let i = 0; i < 3 && dimensions === null; i += 1) {
    if (positive(field(media[i], 'width')) && positive(field(media[i], 'height'))) dimensions = media[i];
  }
  const aspect = first([field(block, 'aspectRatio'), field(block, 'aspect'), field(content, 'aspectRatio'),
    field(child, 'aspectRatio')]);
  const crop = first([field(block, 'crop'), field(content, 'crop'), field(child, 'crop')]) ?? null;
  const src = firstText([field(block, 'src'), field(content, 'src'), field(child, 'src'), field(block, 'content')]);
  const each = (/** @type {string} */ key) => firstText([field(block, key), field(content, key), field(child, key)]);
  return {
    kind: 'media',
    mediaType: text(field(child, 'type')) ?? text(field(content, 'type')) ?? field(block, 'type'),
    src,
    alt: frameWords(block, src) || each('alt'),
    caption: first([field(block, 'caption'), field(content, 'caption'), field(child, 'caption')]) ?? null,
    aspect: aspect ?? (dimensions ? { width: field(dimensions, 'width'), height: field(dimensions, 'height') } : null),
    crop: { fit: each('fit'), value: crop },
    focal: focalPoint(reads, frameFocal) ?? focalPoint(reads, first([field(block, 'focal'), field(crop, 'focal'),
      field(content, 'focal'), field(child, 'focal')])),
  };
}

/** A pane's title, binding, flags and media fallback, each output value cloned. @param {Reads} reads
 * @param {unknown} source @param {unknown} focal @param {boolean} readOnly @returns {Meta} */
export function describe(reads, source, focal, readOnly) {
  /** @type {Record<string, unknown>} */ const block = isRecord(source) ? source : { __proto__: null };
  const binding = field(block, 'binding') ?? null;
  const fieldKey = field(binding, 'field') ?? null, token = field(binding, 'token');
  const mode = field(binding, 'mode') ?? null;
  const writable = !readOnly && field(block, 'readOnly') !== true;
  const editable = writable && field(block, 'editable') !== false;
  const doc = typeof fieldKey === 'string' && fieldKey !== '' && !begins(fieldKey, 'doc.');
  return /** @type {Meta} */ ({
    title: blockTitle(asBlock(block), isMedia(field(block, 'type'))),
    binding: clone(reads, binding),
    fieldKey,
    fieldToken: text(token) ?? (doc ? `doc.${fieldKey}` : fieldKey),
    bindingMode: mode,
    editable,
    capabilities: { move: writable, resize: writable, edit: editable,
      bind: editable && field(block, 'bindable') !== false },
    fallback: clone(reads, mediaFallback(reads, block, focal)),
  });
}
