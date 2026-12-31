import { fieldPath } from '../model/binding.js';
import { codePieces } from '../model/rich-text.js';
import { drawGroup, paneGroups } from './tui-bands.js';
import { wrap } from './tui-cells.js';
import { wrapTitle } from './tui-title.js';
import { leads } from './tui-callout.js';
import { actionLabel, paneDestination } from './tui-destination.js';
import { detailRows, firstText, paneLabel, proseLines } from './tui-detail.js';
import {
  ART, DESTINATION, INDENT, MEDIA, fieldRows, hang, headingRule, mediaMarker, validCols, validId,
} from './tui-rows.js';

export { paneDetail } from './tui-detail.js';
export { paneList } from './tui-list.js';
export { paneExpectation, validateTuiFrame } from './tui-frame-check.js';

const apply = Reflect.apply, construct = Reflect.construct, SavedTypeError = TypeError, SavedRangeError = RangeError;
/** A built-in called through the saved apply. @param {Function} f */
const saved = (f) => (/** @type {any[]} */ ...args) => apply(f, undefined, args);
const ownKeys = saved(Reflect.ownKeys), describe = saved(Reflect.getOwnPropertyDescriptor), has = saved(Object.hasOwn);
const define = saved(Reflect.defineProperty), isArray = saved(Array.isArray), safe = saved(Number.isSafeInteger);
const protoOf = saved(Reflect.getPrototypeOf), setHas = Set.prototype.has, test = RegExp.prototype.test;
const { join, every } = Array.prototype, next = protoOf(protoOf((function* () {})())).next;
const UNREADABLE = 'terminal input must be own data';

/** @param {ErrorConstructor} Kind @param {string} message @returns {never} */
const fail = (Kind, message) => { throw construct(Kind, [message]); };
const refuse = (/** @type {string} */ message) => fail(SavedTypeError, message);
/** No setter runs. @param {object} to @param {PropertyKey} key @param {unknown} value */
const put = (to, key, value) => define(to, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
  enumerable: true, writable: true, configurable: true }));
/** @param {any[]} list @param {unknown} value */
const push = (list, value) => put(list, list.length, value);
/** @param {any[]} list @param {readonly unknown[]} all */
const pushAll = (list, all) => { for (let i = 0; i < all.length; i++) push(list, all[i]); };

/** A throwing or revoked proxy throws a fresh TypeError. @template T @param {() => T} read @returns {T} */
const attempt = (read) => { try { return read(); } catch { return refuse(UNREADABLE); } };
/** The own data descriptor at `key`; none for an accessor. @param {any} value @param {PropertyKey} key */
const data = (value, key) => value !== null && (typeof value === 'object' || typeof value === 'function')
  ? attempt(() => { const entry = describe(value, key); return entry && has(entry, 'value') ? entry : undefined; })
  : undefined;
/** @param {unknown} value @param {PropertyKey} key */
const own = (value, key) => { const entry = data(value, key); return entry?.enumerable ? entry.value : undefined; };

/** A list's items: own data at each canonical index below its own length, and no other key.
 * @param {any} value @param {string} message thrown for no list @returns {any[]} */
function listCopy(value, message) {
  if (!attempt(() => isArray(value))) refuse(message);
  const keys = attempt(() => ownKeys(value)), length = data(value, 'length')?.value, items = [];
  if (!safe(length) || length < 0 || length > 0xffffffff || keys.length !== length + 1) refuse(UNREADABLE);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], at = typeof key === 'string' ? +key : -1;
    if (key === 'length') continue;
    const entry = safe(at) && at >= 0 && at < length && '' + at === key && data(value, key);
    if (!entry?.enumerable) refuse(UNREADABLE);
    put(items, at, entry.value);
  }
  return items;
}

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').FieldBinding} Binding */
/** @typedef {import('./tui-rows.js').FieldTitles} FieldTitles */
/** @typedef {{
 *   id: string, type?: string, title?: string, label?: string, heading?: string, text?: string,
 *   alt?: string, caption?: string, href?: unknown,
 *   fieldKey?: string | null, binding?: Binding | null, block?: Block, area?: unknown,
 *   fallback?: { kind?: string, mediaType?: string, src?: unknown, alt?: string | null, caption?: unknown } | null
 * }} TuiNode */
/** @typedef {Readonly<Record<string, readonly string[]>>} ArtRows a figure pane's art rows, by block id */

function fieldKey(/** @type {TuiNode} */ node) {
  const all = [node.fieldKey, node.binding?.field, node.block?.binding?.field];
  let key;
  for (let i = 0; i < 3; i++) {
    if (all[i] == null) continue;
    if (key === undefined) key = all[i];
    if (!fieldPath(key) || all[i] !== key) refuse('a pane needs a consistent Document Field key');
  }
  return key;
}

/**
 * The words in a media pane's stand-in, `[image: …]`, as the frame draws them; the export's parity reads the same.
 * '' when there is nothing to name, which the frame draws as "Media unavailable". @param {TuiNode} node
 */
export function mediaStandIn(node) {
  const { block, fallback } = node;
  const caption = firstText([fallback?.caption, node.caption, block?.caption]);
  // A caption is not a description: one the label already shows reads once, below a stand-in that says so.
  const none = block?.decorative === true || block?.decorative === 'yes' ? 'decorative' : 'no description';
  // An image with an address but no alt is there, just unnamed: only one with nothing to show is unavailable.
  const shown = fallback?.mediaType === 'image' && firstText([fallback?.src, block?.src]);
  const alt = firstText([fallback?.alt, node.alt, block?.alt]);
  return alt || (caption && caption === firstText([paneLabel(node)]) && none) || caption || (shown ? none : '');
}

/**
 * A pane's rows in Web's order: field badge, image stand-in (or its half-block art rows, tui-figure-art.js) above
 * the caption, label (a heading's underlined), link destination, then detail paragraphs and list items.
 * @param {TuiNode} node @param {number} cols @param {string} [sectionId] @param {FieldTitles} [fields]
 * @param {readonly string[]} [art]
 */
function paneRows(node, cols, sectionId, fields, art) {
  const { block, fallback } = node;
  const rows = [];
  const key = fieldKey(node);
  if (key) pushAll(rows, fieldRows(key, cols, fields));

  const type = node.type ?? block?.type, pair = leads(type), lead = pair[0];
  if (fallback?.kind === 'media' || apply(setHas, MEDIA, [type])
    || (node.binding ?? block?.binding)?.mode === 'media') {
    const alt = mediaStandIn(node) || 'Media unavailable';
    const drawn = art?.length && apply(every, art, [(/** @type {unknown} */ row) => typeof row === 'string'
      && apply(test, ART, [row]) && row.length <= cols]);
    pushAll(rows, drawn ? art : hang(mediaMarker(type) + alt + ']', cols));
  }
  const prose = type === 'paragraph' || type === 'quote';
  const code = type === 'code' && codePieces(block);
  if (code) pushAll(rows, wrapTitle(code, cols, true));
  const labels = code ? [] : prose ? proseLines(node) : [actionLabel(type, paneLabel(node))];
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i] && !prose) continue;
    const lines = wrap(labels[i], cols - lead.length);
    for (let j = 0; j < lines.length; j++) push(rows, lines[j] ? lead + lines[j] : pair[1]);
    if (type === 'heading') push(rows, headingRule(block?.level, lines));
  }
  const destination = paneDestination(node, sectionId);
  if (destination) pushAll(rows, hang(destination, cols, DESTINATION));
  for (let it = detailRows(node, cols), step; !(step = apply(next, it, [])).done;) push(rows, step.value);
  return rows;
}

/**
 * One pane per node in input order, stacked, or side by side where Web places them in a wide terminal (tui-bands.js;
 * `area` is a node's cells). The focused pane (the first unless focusId is given) has a heavy border, `┏━┓`. Rows
 * start at one indent; a heading is underlined by its level. Panes draw no block id. A width too narrow for a row is
 * refused. Labels read `[ Learn more ]`; `#` or a link to `sectionId` reads "→ top of page". `art` draws a figure's
 * half-block rows above its caption; without them, or with wider rows, it keeps `[image: alt]`. Each pane is copied
 * once with no prototype; a list hole, an extra key, a bad length or a throwing proxy throws a fresh TypeError.
 * @param {readonly TuiNode[]} tuiNodes
 * @param {{ cols?: number, focusId?: string, sectionId?: string, fields?: FieldTitles, art?: ArtRows }} [opts]
 * @returns {string}
 */
export function renderTuiFrame(tuiNodes, opts) {
  const given = own(opts, 'cols'), cols = given === undefined ? 80 : given, art = own(opts, 'art');
  const sectionId = own(opts, 'sectionId'), fields = own(opts, 'fields'), named = own(opts, 'focusId');
  if (!validCols(cols)) fail(SavedRangeError, 'terminal cols must be an integer >= 8');
  const BAD = 'terminal panes need non-empty block ids', list = listCopy(tuiNodes, BAD);
  /** @type {any} */ const arts = { __proto__: null }, panes = [];
  for (let i = 0; i < list.length; i++) {
    const node = list[i], keys = node !== null && typeof node === 'object' ? attempt(() => ownKeys(node)) : [];
    /** @type {any} */ const pane = { __proto__: null };
    for (let k = 0; k < keys.length; k++) if (typeof keys[k] === 'string') put(pane, keys[k], own(node, keys[k]));
    if (!validId(pane.id)) refuse(BAD);
    if (has(arts, pane.id)) refuse('terminal block ids must be unique');
    const rows = own(art, pane.id);
    put(arts, pane.id, rows == null ? undefined : listCopy(rows, 'terminal art rows must be a list'));
    push(panes, pane);
  }
  const focusId = named !== undefined ? named : panes.length ? panes[0].id : undefined;
  if ((panes.length || focusId !== undefined) && !(typeof focusId === 'string' && has(arts, focusId)))
    refuse('focus needs an existing block');

  /** @param {TuiNode} node @param {number} width */
  const rows = (node, width) => {
    const out = /** @type {string[]} */ ([]), cells = width - 4 - INDENT.length;
    const drawn = node ? paneRows(node, cells, sectionId, fields, arts[node.id]) : [];
    for (let i = 0; i < drawn.length; i++) push(out, drawn[i] && INDENT + drawn[i]);
    return out;
  };
  const groups = panes.length ? paneGroups(panes, cols) : [{ columns: [[undefined]], widths: [cols] }];
  const lines = /** @type {string[]} */ ([]), focused = (/** @type {any} */ node) => !!node && node.id === focusId;
  for (let i = 0; i < groups.length; i++) pushAll(lines, drawGroup(groups[i], rows, focused));
  return apply(join, lines, ['\n']);
}
