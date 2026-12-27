// The helpers behind surface-export.js, beside page code that may replace an Array, String, Number, RegExp, Map, Set
// or Error member: every built-in is taken here at load and called through the saved Reflect.apply. Loops are indexed
// with the length checked first, nothing is spread from a list or iterated, and an optional field is read only as own
// data, so a planted Object.prototype member never supplies one.

import { IntentError, isDataRecord } from '../model/intent.js';
import { MailTransformError } from '../ops/mail-transform.js';
import { NIGHT_FILL, NIGHT_INK, NIGHT_MUTED } from '../ops/mail-metric.js';
import { luminance } from './proof-findings.js';
import { mailMessage } from '../ops/mail-compat.js';
import { headingWords } from '../model/block-words.js';
import { renderTuiArt } from '../ops/tui-art.js';
import { DEPTH, STEPS } from './surface-export-read.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedMap = Map, SavedSet = Set, SavedString = String, SavedError = Error, SavedTypeError = TypeError;
export const apply = SavedReflect.apply;
const construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger;
const hex = SavedNumber.prototype.toString, padStart = SavedString.prototype.padStart;
const exec = RegExp.prototype.exec, hasInstance = Function.prototype[Symbol.hasInstance];
const mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;

/** @import { Finding } from '../model/types.js' */

/** Appends `value` as plain data: no Array.prototype setter runs. @param {unknown[]} list @param {unknown} value */
export function push(list, value) {
  apply(define, undefined, [list, list.length, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
    enumerable: true, writable: true, configurable: true })]);
}
/** @param {unknown} value @returns {value is unknown[]} */
export const listed = (value) => apply(isArray, undefined, [value]);
/** The value's own data field `key`, or undefined: no getter runs and no prototype answers.
 * @param {unknown} value @param {PropertyKey} key @returns {unknown} */
export function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  const entry = apply(describe, undefined, [value, key]);
  return entry !== undefined && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
}
/** The list's items that `test` keeps. @template T @param {T[]} list @param {(item: T, at: number) => unknown} test */
export function keep(list, test) {
  /** @type {T[]} */ const out = [];
  for (let i = 0; i < list.length; i++) if (test(list[i], i)) push(out, list[i]);
  return out;
}
/** Each item through `to`. @template T, U @param {T[]} list @param {(item: T, at: number) => U} to */
export function each(list, to) {
  /** @type {U[]} */ const out = [];
  for (let i = 0; i < list.length; i++) push(out, to(list[i], i));
  return out;
}
/** Whether the list holds `value`. @param {unknown} list @param {unknown} value */
export function holds(list, value) {
  if (!listed(list)) return false;
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}
/** A fresh Map with the saved constructor. @template T @returns {Map<unknown, T>} */
export const newMap = () => /** @type {Map<unknown, T>} */ (construct(SavedMap, []));
/** @template T @param {Map<unknown, T>} map @param {unknown} key @returns {T | undefined} */
export const lookup = (map, key) => apply(mapGet, map, [key]);
/** @template T @param {Map<unknown, T>} map @param {unknown} key @param {T} value */
export const keyed = (map, key, value) => { apply(mapSet, map, [key, value]); };
/** A fresh Set with the saved constructor. */
export const newSet = () => /** @type {Set<unknown>} */ (construct(SavedSet, []));
/** @param {Set<unknown>} set @param {unknown} value */
export const has = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const add = (set, value) => { apply(setAdd, set, [value]); };
/** Whether `value` was made by `Ctor`, by the saved ordinary instance check. @param {Function} Ctor
 * @param {unknown} value */
const madeBy = (Ctor, value) => apply(hasInstance, Ctor, [value]) === true;

/** @param {string} code @param {string} path @param {string} message @returns {never} */
export function refuse(code, path, message) {
  const error = construct(SavedTypeError, [message]);
  apply(define, undefined, [error, 'code', { __proto__: null, value: code, writable: true, configurable: true }]);
  apply(define, undefined, [error, 'path', { __proto__: null, value: path, writable: true, configurable: true }]);
  throw error;
}

/** @param {unknown} error @param {string} code @param {string} path @returns {Finding[]} */
export function failure(error, code, path) {
  if (madeBy(MailTransformError, error)) return [/** @type {MailTransformError} */ (error).finding];
  if (madeBy(IntentError, error)) return /** @type {IntentError} */ (error).findings;
  const named = own(error, 'code'), at = own(error, 'path'), message = own(error, 'message');
  return [{ code: typeof named === 'string' ? named : code, path: typeof at === 'string' ? at : path,
    message: madeBy(SavedError, error) && typeof message === 'string' ? message : 'Export failed' }];
}

/** @typedef {readonly [number, number, number]} Channels */
/** @param {unknown} channels @param {string} path */
function swatch(channels, path) {
  let out = '#';
  const bad = 'Supply three integer channels from 0 to 255';
  if (!listed(channels) || channels.length !== 3) refuse('email-theme', path, bad);
  for (let i = 0; i < 3; i++) {
    const value = channels[i];
    if (typeof value !== 'number' || !isInteger(value) || value < 0 || value > 255) {
      refuse('email-theme', path, bad);
    }
    out += apply(padStart, apply(hex, value, [16]), [2, '0']);
  }
  return out;
}

/** Package the validated stack as a self-contained message. Theme values come from the caller's tokens.
 * @param {string} stack @param {unknown} theme */
export function emailMessage(stack, theme) {
  let head = '';
  if (theme !== undefined) {
    const ink = swatch(own(theme, 'ink'), 'emailTheme.ink');
    const tablePaper = swatch(own(theme, 'paper'), 'emailTheme.paper');
    // The outer table paints the paper under every card. Keep nested button and column tables independent.
    const cards = apply(exec, / data-block-type="callout"/, [stack]);
    const base = luminance(tablePaper) + 0.05, tint = luminance(NIGHT_FILL) + 0.05;
    const face = base / tint < 1.08 && tint / base < 1.08 ? NIGHT_MUTED : NIGHT_FILL;
    const pair = cards ? ` --ui-mail-card: ${face}; --ui-mail-ink: ${NIGHT_INK};` : '';
    const rule = cards ? ' td[data-block-type=callout] { background-color: var(--ui-mail-card) !important;'
      + ' color: var(--ui-mail-ink) !important; }' : '';
    const tag = 'style';
    head = '<meta name="color-scheme" content="light dark">' +
      `<${tag}>:root { --bark-mail-ink: ${ink}; --bark-mail-paper: ${tablePaper};${pair} }` +
      '@media (prefers-color-scheme: dark) {' +
      ' body, body > table, .mail-credit { color: var(--bark-mail-ink) !important; ' +
      `background-color: var(--bark-mail-paper) !important; }${rule} }</${tag}>`;
  }
  return mailMessage(stack, head);
}

/** @param {import('../model/binding.js').BindingBlock} block */
export const headingCopy = (block) => headingWords(block) ?? own(block, 'label');

/** @template {import('../model/binding.js').BindingBlock} B @param {B} block @returns {B} */
export function parityBlock(block) {
  return own(block, 'type') === 'heading' ? { ...block, heading: headingCopy(block) } : block;
}

/** A label's words, one reading per call: past DEPTH levels or STEPS values it reads no further. */
export function textReader() {
  let steps = 0;
  // Each value is paid for before it is read: once the steps run out, or past DEPTH, nothing more is read.
  /** @param {number} depth */
  const spend = (depth) => steps < STEPS && depth <= DEPTH && ++steps > 0;
  /** @param {unknown} value @param {number} depth @returns {string} */
  function textOf(value, depth) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return SavedString(value);
    }
    if (listed(value)) {
      let out = '';
      for (let i = 0; i < value.length && spend(depth + 1); i++) out += textOf(value[i], depth + 1);
      return out;
    }
    if (value === null || typeof value !== 'object') return '';
    const blocks = own(value, 'blocks');
    if (listed(blocks)) {
      let out = '';
      for (let i = 0; i < blocks.length && spend(depth + 1); i++) {
        out += `${i ? ' ' : ''}${textOf(blocks[i], depth + 1)}`;
      }
      return out;
    }
    return spend(depth + 1) ? textOf(own(value, 'text') ?? own(value, 'content'), depth + 1) : '';
  }
  return (/** @type {unknown} */ value) => spend(0) ? textOf(value, 0) : '';
}

const VISIBLE = /[^\s\p{Cc}\p{Bidi_Control}\p{Default_Ignorable_Code_Point}\p{Mark}]/u;
/** @param {string} text */
const visible = (text) => apply(exec, VISIBLE, [text]) !== null;

/** A pane's title: the block's own words when it has visible ones. @param {unknown} node
 * @param {(value: unknown) => string} textOf */
export function paneLabel(node, textOf) {
  const block = /** @type {import('../model/binding.js').BindingBlock} */ (own(node, 'block'));
  const title = own(node, 'title'), fallback = own(node, 'fallback');
  const type = own(block, 'type');
  if (type === 'code' || type === 'gallery') return title;
  if (title === '' || type === 'action' || type === 'hero' || type === 'card' || type === 'cards') return title;
  const field = (/** @type {string} */ key) => own(block, key);
  if (type === 'form' && typeof field('text') === 'string') return title;
  const label = type === 'heading' ? headingCopy(block)
    : fallback ? own(fallback, 'caption') ?? field('label')
    : type === 'link' || type === 'button' ? field('label') ?? field('text')
    : field('text') ?? field('content') ?? field('heading') ?? field('title');
  const text = textOf(label);
  return visible(text) ? text : title;
}

/** Each media pane's art, from media input keyed by block ID. @param {unknown} nodes @param {unknown} terminal */
export function renderArt(nodes, terminal) {
  const named = own(terminal, 'media'), media = named === undefined ? {} : named, artMode = own(terminal, 'artMode');
  if (!isDataRecord(media)) refuse('tui-media', 'tui.media', 'Media must be keyed by block ID');
  const panes = listed(nodes) ? keep(nodes, (node) => own(node, 'fallback')) : [];
  const ids = newSet();
  for (let i = 0; i < panes.length; i++) add(ids, own(panes[i], 'id'));
  const names = apply(ownKeys, undefined, [media]);
  for (let i = 0; i < names.length; i++) {
    const id = names[i];
    if (!has(ids, id)) refuse('tui-media', `tui.media.${typeof id === 'string' ? id : ''}`,
      'Media input needs a projected media pane');
  }
  return each(panes, (pane) => {
    // A pane's id is the projected block's: always a string.
    const id = /** @type {string} */ (own(pane, 'id')), fallback = own(pane, 'fallback'), area = own(pane, 'area');
    const input = apply(hasOwn, undefined, [media, id]) ? own(media, id) : {};
    if (!isDataRecord(input)) refuse('tui-media', `tui.media.${id}`, 'Media input must be a record');
    const box = /** @type {number[]} */ (listed(area) && area.length === 4 ? area : [0, 0, 0, 0]);
    const art = /** @type {Parameters<typeof renderTuiArt>} */ ([{ pixels: own(input, 'pixels'),
      focalBand: own(input, 'focalBand'), fallback }, { cols: box[3] - box[1], rows: box[2] - box[0], mode: artMode }]);
    const result = renderTuiArt(art[0], art[1]);
    return { id, result };
  });
}
