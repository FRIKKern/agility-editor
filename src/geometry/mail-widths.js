import { isDataRecord } from '../model/intent.js';
import { TIER1_SURFACES } from '../model/surface-id.js';

export const MAIL_VIEWPORT_WIDTHS = Object.freeze([320, 375, 480, 600]);
const SHEET_WIDTH = TIER1_SURFACES.email.viewports[0].width;
const TOUCH_MINIMUM = 44;
const ACTION_TYPES = new Set(['action', 'button', 'cta', 'link']);

/** @typedef {import('../model/types.js').Finding & { delta: number }} WidthFinding */

/** @param {object} value @param {PropertyKey} key @param {string} path @returns {unknown} */
function ownData(value, key, path) {
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (!entry || !Object.hasOwn(entry, 'value')) throw new TypeError(`${path} needs own data properties`);
  return entry.value;
}

/** @param {unknown} value @param {string} path @returns {Record<PropertyKey, unknown>} */
function readRecord(value, path) {
  if (!isDataRecord(value) || Array.isArray(value)) throw new TypeError(`${path} must be a plain object`);
  const fields = Object.create(null);
  for (const key of Reflect.ownKeys(value)) fields[key] = ownData(value, key, `${path}.${String(key)}`);
  return fields;
}

/** @param {unknown} value @param {string} path @param {number} min @param {number} [max] */
function readList(value, path, min, max = Number.MAX_SAFE_INTEGER) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    throw new TypeError(`${path} must be an array with the standard prototype`);
  }
  const length = /** @type {number} */ (ownData(value, 'length', path));
  if (!Number.isSafeInteger(length) || length < min || length > max) {
    throw new RangeError(`${path} must have between ${min} and ${max} entries`);
  }
  if (Reflect.ownKeys(value).length !== length + 1) throw new TypeError(`${path} must be a dense array`);
  return Array.from({ length }, (_, i) => ownData(value, i, `${path}[${i}]`));
}

/** @param {unknown} value @param {string} path @param {number} min @param {number} [max] */
function whole(value, path, min, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${path} must be a whole number from ${min} to ${max}`);
  }
  return Math.max(0, value);
}

/** @param {unknown} value @param {string} path */
function measurement(value, path) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new RangeError(`${path} must be a finite nonnegative pixel measurement`);
  }
  return Math.max(0, value);
}

/** @param {unknown} value @param {string} path */
function readSlot(value, path) {
  const { type, interactive: flag, widthPx, heightPx } = readRecord(value, path);
  if (type !== undefined && (typeof type !== 'string' || !type.trim())) {
    throw new TypeError(`${path}.type must be a nonempty string`);
  }
  if (flag !== undefined && typeof flag !== 'boolean') throw new TypeError(`${path}.interactive must be a boolean`);
  const interactive = flag ?? (typeof type === 'string' && ACTION_TYPES.has(type));
  return { interactive, widthPx: widthPx === undefined ? undefined : measurement(widthPx, `${path}.widthPx`),
    heightPx: interactive || heightPx !== undefined ? measurement(heightPx, `${path}.heightPx`) : undefined };
}

/** @param {unknown} value @param {string} path @param {Set<string>} ids */
function readColumn(value, path, ids) {
  const { id, span = 1, slots } = readRecord(value, path);
  if (typeof id !== 'string' || !id.trim() || ids.has(id)) {
    throw new TypeError(`${path}.id must be a unique nonempty string`);
  }
  ids.add(id);
  return { id, span: whole(span, `${path}.span`, 1, SHEET_WIDTH),
    slots: slots === undefined ? [] : readList(slots, `${path}.slots`, 0)
      .map((slot, i) => readSlot(slot, `${path}.slots[${i}]`)) };
}

/** @param {unknown} input */
function readLayout(input) {
  const { columns: source, containerWidthPx: width = SHEET_WIDTH, paddingPx, gutterPx = 0, stackBelowPx = width,
    minColumnWidthPx = 1, minTouchTargetPx = TOUCH_MINIMUM } = readRecord(input, 'layout');
  const padding = paddingPx === undefined ? Object.create(null) : readRecord(paddingPx, 'paddingPx');
  const { leftPx = 0, rightPx = 0 } = padding;
  const containerWidthPx = whole(width, 'containerWidthPx', 1, SHEET_WIDTH);
  const ids = new Set();
  const columns = readList(source, 'columns', 1, SHEET_WIDTH)
    .map((column, i) => readColumn(column, `columns[${i}]`, ids));
  return { columns, containerWidthPx, totalSpan: columns.reduce((sum, { span }) => sum + span, 0),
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
  if (delta > 0) findings.push(Object.freeze({ code, path, message, delta }));
}

/** @param {WidthFinding[]} findings @param {ReturnType<typeof readColumn>['slots']} slots
 * @param {string} columnPath @param {number} widthPx @param {number} touchPx */
function checkSlots(findings, slots, columnPath, widthPx, touchPx) {
  slots.forEach((slot, index) => {
    const path = `${columnPath}.slots[${index}]`;
    const requestedWidth = slot.widthPx ?? widthPx;
    shortfall(findings, 'horizontal-overflow', path, 'slot exceeds its column width', requestedWidth - widthPx);
    if (!slot.interactive) return;
    shortfall(findings, 'touch-width', path, 'target is too narrow', touchPx - Math.min(widthPx, requestedWidth));
    shortfall(findings, 'touch-height', path, 'target is too short', touchPx - slot.heightPx);
  });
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
    const actual = Math.min(available, desired);
    available -= actual;
    return actual;
  };
  const leftPx = reserve(layout.leftPx);
  const rightPx = reserve(layout.rightPx);
  const gutters = Object.freeze(Array.from({ length: gutterCount }, () => reserve(gutterPx)));
  const paddingPx = Object.freeze({ leftPx, rightPx });

  const minimum = available >= columns.length ? 1 : 0;
  let spans = 0, edge = 0, xPx = leftPx;
  const tracks = columns.map(({ id, span, slots }, index) => {
    spans += span;
    // Round shared boundaries once and reserve a pixel for each following track when space permits.
    const ideal = Math.floor(available * spans / totalSpan);
    const limit = available - minimum * (columns.length - index - 1);
    const next = Math.min(limit, Math.max(edge + minimum, ideal));
    const width = stacked ? available : next - edge;
    const column = Object.freeze({ id, row: stacked ? index : 0, xPx, widthPx: width });
    const path = `columns[${index}]`;
    shortfall(findings, 'column-starvation', path, 'column is too narrow', minColumnWidthPx - width);
    checkSlots(findings, slots, path, width, minTouchTargetPx);
    edge = next;
    if (!stacked) xPx += width + (index < gutterCount ? gutters[index] : 0);
    return column;
  });
  return Object.freeze({ widthPx, mode: stacked ? 'stack' : 'columns', paddingPx, gutterWidthsPx: gutters,
    columns: Object.freeze(tracks), findings: Object.freeze(findings), ok: findings.length === 0 });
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
  desktop.columns.forEach(({ widthPx }, index) => {
    cells.push(widthPx);
    if (index < desktop.gutterWidthsPx.length) cells.push(desktop.gutterWidthsPx[index]);
  });
  cells.push(desktop.paddingPx.rightPx);
  const outlook = Object.freeze({ ...desktop, ghostCellWidthsPx: Object.freeze(cells) });
  const viewports = Object.freeze(MAIL_VIEWPORT_WIDTHS.map((viewportWidthPx) => {
    const width = Math.min(viewportWidthPx, containerWidthPx);
    const stacked = columns.length > 1 && width < stackBelowPx;
    const fit = width === containerWidthPx ? desktop : fitWidth(width, layout, stacked);
    return Object.freeze({ viewportWidthPx, sheetXPx: Math.floor((viewportWidthPx - width) / 2), ...fit });
  }));
  return Object.freeze({ surface: 'email', containerWidthPx, stackBelowPx, minColumnWidthPx, minTouchTargetPx,
    outlook, viewports, ok: outlook.ok && viewports.every((frame) => frame.ok) });
}
