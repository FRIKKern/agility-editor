// Email row widths. The layout is read as own data, each (object, key) once per call even when objects are shared:
// an accessor is refused unrun, a non-enumerable key is no field, and a proxy's throwing trap is refused as data.
// Built-ins and error classes are taken at load and output is written with null-prototype descriptors, so a page
// that replaces them or plants an Object.prototype or Array.prototype member later changes no answer.
import { TIER1_SURFACES } from '../model/surface-id.js';
import { push, readList, readRecord, reader } from './mail-widths-read.js';

const freeze = Object.freeze, apply = Reflect.apply, { isSafeInteger, isFinite, MAX_SAFE_INTEGER } = Number;
const { min, max, floor } = Math, SavedSet = Set, setHas = Set.prototype.has, setAdd = Set.prototype.add;
const trim = String.prototype.trim, SavedTypeError = TypeError, SavedRangeError = RangeError;

export const MAIL_VIEWPORT_WIDTHS = freeze([320, 375, 480, 600]);
const SHEET_WIDTH = TIER1_SURFACES.email.viewports[0].width;
const TOUCH_MINIMUM = 44;
const ACTION_TYPES = new SavedSet(['action', 'button', 'cta', 'link']);

/** @typedef {import('../model/types.js').Finding & { delta: number }} WidthFinding */
/** @typedef {import('./mail-widths-read.js').Ask} Ask */

/** @param {unknown} value @param {string} path @param {number} least @param {number} [most] */
function whole(value, path, least, most = MAX_SAFE_INTEGER) {
  if (typeof value !== 'number' || !isSafeInteger(value) || value < least || value > most) {
    throw new SavedRangeError(`${path} must be a whole number from ${least} to ${most}`);
  }
  return max(0, value);
}

/** @param {unknown} value @param {string} path */
function measurement(value, path) {
  if (typeof value !== 'number' || !isFinite(value) || value < 0 || value > MAX_SAFE_INTEGER) {
    throw new SavedRangeError(`${path} must be a finite nonnegative pixel measurement`);
  }
  return max(0, value);
}

/** @param {unknown} text */
const filled = (text) => typeof text === 'string' && apply(trim, text, []) !== '';

/** @param {Ask} ask @param {unknown} value @param {string} path */
function readSlot(ask, value, path) {
  const { type, interactive: flag, widthPx, heightPx } = readRecord(ask, value, path);
  if (type !== undefined && !filled(type)) throw new SavedTypeError(`${path}.type must be a nonempty string`);
  if (flag !== undefined && typeof flag !== 'boolean') {
    throw new SavedTypeError(`${path}.interactive must be a boolean`);
  }
  const interactive = flag ?? (typeof type === 'string' && apply(setHas, ACTION_TYPES, [type]));
  return { interactive, widthPx: widthPx === undefined ? undefined : measurement(widthPx, `${path}.widthPx`),
    heightPx: interactive || heightPx !== undefined ? measurement(heightPx, `${path}.heightPx`) : undefined };
}

/** @param {Ask} ask @param {unknown} value @param {string} path @param {Set<string>} ids */
function readColumn(ask, value, path, ids) {
  const { id, span = 1, slots } = readRecord(ask, value, path);
  if (!filled(id) || apply(setHas, ids, [id])) throw new SavedTypeError(`${path}.id must be a unique nonempty string`);
  apply(setAdd, ids, [id]);
  const list = slots === undefined ? [] : readList(ask, slots, `${path}.slots`, 0), read = [];
  for (let i = 0; i < list.length; i++) push(read, readSlot(ask, list[i], `${path}.slots[${i}]`));
  return { id: /** @type {string} */ (id), span: whole(span, `${path}.span`, 1, SHEET_WIDTH), slots: read };
}

/** @param {unknown} input */
function readLayout(input) {
  const ask = reader();
  const { columns: source, containerWidthPx: width = SHEET_WIDTH, paddingPx, gutterPx = 0, stackBelowPx = width,
    minColumnWidthPx = 1, minTouchTargetPx = TOUCH_MINIMUM } = readRecord(ask, input, 'layout');
  const padding = paddingPx === undefined ? { __proto__: null } : readRecord(ask, paddingPx, 'paddingPx');
  const { leftPx = 0, rightPx = 0 } = padding;
  const containerWidthPx = whole(width, 'containerWidthPx', 1, SHEET_WIDTH);
  const ids = new SavedSet(), list = readList(ask, source, 'columns', 1, SHEET_WIDTH), columns = [];
  let totalSpan = 0;
  for (let i = 0; i < list.length; i++) {
    const column = readColumn(ask, list[i], `columns[${i}]`, ids);
    push(columns, column);
    totalSpan += column.span;
  }
  return { columns, containerWidthPx, totalSpan,
    leftPx: whole(leftPx, 'paddingPx.leftPx', 0, SHEET_WIDTH),
    rightPx: whole(rightPx, 'paddingPx.rightPx', 0, SHEET_WIDTH),
    gutterPx: whole(gutterPx, 'gutterPx', 0, SHEET_WIDTH),
    stackBelowPx: whole(stackBelowPx, 'stackBelowPx', 0, containerWidthPx),
    minColumnWidthPx: whole(minColumnWidthPx, 'minColumnWidthPx', 1),
    minTouchTargetPx: whole(minTouchTargetPx, 'minTouchTargetPx', TOUCH_MINIMUM) };
}

/** @param {WidthFinding[]} findings @param {string} code @param {string} path @param {string} message
 * @param {number} delta */
function shortfall(findings, code, path, message, delta) {
  if (delta > 0) push(findings, freeze({ code, path, message, delta }));
}

/** @param {WidthFinding[]} findings @param {ReturnType<typeof readColumn>['slots']} slots
 * @param {string} columnPath @param {number} widthPx @param {number} touchPx */
function checkSlots(findings, slots, columnPath, widthPx, touchPx) {
  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index], path = `${columnPath}.slots[${index}]`;
    const requestedWidth = slot.widthPx ?? widthPx;
    shortfall(findings, 'horizontal-overflow', path, 'slot exceeds its column width', requestedWidth - widthPx);
    if (!slot.interactive) continue;
    shortfall(findings, 'touch-width', path, 'target is too narrow', touchPx - min(widthPx, requestedWidth));
    shortfall(findings, 'touch-height', path, 'target is too short', touchPx - slot.heightPx);
  }
}

/** @param {number} widthPx @param {ReturnType<typeof readLayout>} layout @param {boolean} stacked */
function fitWidth(widthPx, layout, stacked) {
  const { columns, gutterPx, totalSpan, minColumnWidthPx, minTouchTargetPx } = layout;
  const gutterCount = stacked ? 0 : columns.length - 1;
  const reservedPx = layout.leftPx + layout.rightPx + gutterCount * gutterPx;
  /** @type {WidthFinding[]} */ const findings = [];
  shortfall(findings, 'horizontal-overflow', 'spacing', 'padding and gutters exceed the sheet', reservedPx - widthPx);

  // Keep every box inside the sheet even when the requested spacing alone exceeds it.
  let available = widthPx;
  const reserve = (/** @type {number} */ desired) => {
    const actual = min(available, desired);
    available -= actual;
    return actual;
  };
  const leftPx = reserve(layout.leftPx);
  const rightPx = reserve(layout.rightPx);
  /** @type {number[]} */ const gutters = [];
  for (let i = 0; i < gutterCount; i++) push(gutters, reserve(gutterPx));
  const paddingPx = freeze({ leftPx, rightPx });

  const minimum = available >= columns.length ? 1 : 0;
  let spans = 0, edge = 0, xPx = leftPx;
  const tracks = [];
  for (let index = 0; index < columns.length; index++) {
    const { id, span, slots } = columns[index];
    spans += span;
    // Round shared boundaries once and reserve a pixel for each following track when space permits.
    const ideal = floor(available * spans / totalSpan);
    const limit = available - minimum * (columns.length - index - 1);
    const next = min(limit, max(edge + minimum, ideal));
    const width = stacked ? available : next - edge;
    push(tracks, freeze({ id, row: stacked ? index : 0, xPx, widthPx: width }));
    const path = `columns[${index}]`;
    shortfall(findings, 'column-starvation', path, 'column is too narrow', minColumnWidthPx - width);
    checkSlots(findings, slots, path, width, minTouchTargetPx);
    edge = next;
    if (!stacked) xPx += width + (index < gutterCount ? gutters[index] : 0);
  }
  return freeze({ widthPx, mode: stacked ? 'stack' : 'columns', paddingPx, gutterWidthsPx: freeze(gutters),
    columns: freeze(tracks), findings: freeze(findings), ok: findings.length === 0 });
}

/**
 * Plan one Email row and its fluid-hybrid stack at 320, 375, 480 and 600px. The sheet is capped at 600px.
 * Columns take an id, an optional whole span (default 1), and optional slots. A slot can specify its measured
 * width (widthPx) or fill the column. Action, button, cta and link types are interactive by default, with an
 * optional interactive flag overriding that choice. Interactive slots require a measured height (heightPx).
 *
 * Set containerWidthPx to a smaller sheet, paddingPx to { leftPx, rightPx }, and gutterPx to the horizontal gap.
 * Multi-column rows stack in input order strictly below stackBelowPx (default sheet width, 0 disables stacking).
 * Stacked rows fill the padded sheet with no horizontal gutters. All layout settings use whole pixels, with
 * minColumnWidthPx defaulting to 1 and minTouchTargetPx defaulting to 44. Slot measurements may be fractional.
 * A list holds at most 65535 entries, and a layout at most a million values.
 *
 * Outlook uses the fixed sheet. ghostCellWidthsPx lists the left padding, each column interleaved with the
 * gutters, and the right padding in physical order, including zero-width cells. Coordinates are sheet-relative.
 * Findings report positive shortfalls in pixels. Over-budget spacing is clipped in padding-then-gutter order.
 * @param {unknown} input
 */
export function solveMailWidths(input) {
  const layout = readLayout(input);
  const { columns, containerWidthPx, stackBelowPx, minColumnWidthPx, minTouchTargetPx } = layout;
  const desktop = fitWidth(containerWidthPx, layout, false);
  const cells = [desktop.paddingPx.leftPx];
  for (let index = 0; index < desktop.columns.length; index++) {
    push(cells, desktop.columns[index].widthPx);
    if (index < desktop.gutterWidthsPx.length) push(cells, desktop.gutterWidthsPx[index]);
  }
  push(cells, desktop.paddingPx.rightPx);
  const outlook = freeze({ ...desktop, ghostCellWidthsPx: freeze(cells) });
  const viewports = [];
  let ok = outlook.ok;
  for (let i = 0; i < MAIL_VIEWPORT_WIDTHS.length; i++) {
    const viewportWidthPx = MAIL_VIEWPORT_WIDTHS[i], width = min(viewportWidthPx, containerWidthPx);
    const stacked = columns.length > 1 && width < stackBelowPx;
    const fit = width === containerWidthPx ? desktop : fitWidth(width, layout, stacked);
    push(viewports, freeze({ viewportWidthPx, sheetXPx: floor((viewportWidthPx - width) / 2), ...fit }));
    ok = ok && fit.ok;
  }
  return freeze({ surface: 'email', containerWidthPx, stackBelowPx, minColumnWidthPx, minTouchTargetPx,
    outlook, viewports: freeze(viewports), ok });
}
