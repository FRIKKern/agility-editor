import { types } from 'node:util';

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const ACCESSOR = Symbol('accessor');
const { freeze } = Object;

/** @typedef {(typeof SURFACES)[number]} Surface */
/** @typedef {{ rowTolerance: number, direction: 'ltr' | 'rtl' }} Settings */
/** @typedef {{ block: string, x: number, y: number, w: number }} Box */
/** @typedef {{ blockId?: string, precedingBlockId?: string, focusId?: string, tabindex?: number }} Details */
/** @typedef {Details & { code: string, path: string, severity: 'error', surface?: Surface }} Violation */
/** @typedef {(code: string, path: string, details?: Details) => void} Report */

/** @param {unknown} value @returns {value is object} */
function record(value) {
  if (value === null || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @param {object} value @param {PropertyKey} key @returns {unknown} */
function data(value, key) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor) return undefined;
  return Object.hasOwn(descriptor, 'value') ? descriptor.value : ACCESSOR;
}

/** @param {unknown} value @param {string} key */
const own = (value, key) => record(value) ? data(value, key) : undefined;
/** @param {unknown} value @returns {value is string} */
const id = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);
/** @param {unknown} value @returns {value is number} */
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const keys = (value) => record(value) ? Object.getOwnPropertyNames(value).sort() : [];
const keyPath = (key) => `[${JSON.stringify(key)}]`;

/** @template T @param {unknown} value @param {(value: unknown) => T | null} parse @param {boolean} allowEmpty */
function list(value, parse, allowEmpty = false) {
  if (types.isProxy(value) || !Array.isArray(value)) return null;
  const length = /** @type {number} */ (data(value, 'length'));
  if (!allowEmpty && length === 0) return null;
  const rows = [];
  for (let index = 0; index < length; index++) {
    const row = parse(data(value, index));
    if (row === null) return null;
    rows.push(row);
  }
  return rows;
}

/** @param {unknown} value */
function readingOrder(value) {
  const rows = list(value, (item) => id(item) ? item : null);
  return rows && new Set(rows).size === rows.length ? rows : null;
}

/** @param {unknown} value @returns {Box | null} */
function box(value) {
  const block = own(value, 'block');
  const x = own(value, 'x');
  const y = own(value, 'y');
  const w = own(value, 'w');
  const h = own(value, 'h');
  if (!id(block) || !finite(x) || !finite(y) || !finite(w) || !finite(h)) return null;
  return w > 0 && h > 0 && finite(x + w) && finite(y + h) ? { block, x, y, w } : null;
}

/** @param {readonly string[] | null} order */
const ranks = (order) => new Map(order?.map((blockId, index) => [blockId, index]));

/** @param {unknown} value @param {Settings} settings @param {Map<string, number>} rank */
function visualOrder(value, { rowTolerance, direction }, rank) {
  const boxes = list(value, box);
  if (!boxes || new Set(boxes.map(({ block }) => block)).size !== boxes.length) return null;
  const byTop = boxes.sort((a, b) => a.y - b.y || (a.block < b.block ? -1 : 1));
  const byEdge = direction === 'rtl' ? (a, b) => (b.x + b.w) - (a.x + a.w) : (a, b) => a.x - b.x;
  const order = [];
  // Anchor a row at its topmost box so a chain of small offsets cannot merge adjacent rows.
  for (let start = 0, end = 0; start < byTop.length; start = end) {
    end = start + 1;
    while (end < byTop.length && byTop[end].y - byTop[start].y <= rowTolerance) end++;
    const row = byTop.slice(start, end).sort((a, b) => byEdge(a, b) || a.y - b.y
      || (rank.get(a.block) ?? Infinity) - (rank.get(b.block) ?? Infinity));
    for (const item of row) order.push(item.block);
  }
  return freeze(order);
}

/** Report one inversion per displaced block, using the preceding block with the highest expected rank.
 * @param {Map<string, number>} expected @param {readonly string[]} actual @param {string} code
 * @param {string} path @param {Report} report
 */
function compare(expected, actual, code, path, report) {
  const seen = new Set(actual);
  for (const blockId of expected.keys()) {
    if (!seen.has(blockId)) report('missing-block', path, { blockId });
  }
  let highest = -1;
  let precedingBlockId;
  for (const blockId of actual) {
    const rank = expected.get(blockId);
    if (rank === undefined) report('unexpected-block', path, { blockId });
    else if (rank < highest) report(code, path, { blockId, precedingBlockId });
    else { highest = rank; precedingBlockId = blockId; }
  }
}

/** @param {unknown} capture @param {Settings | null} settings @param {Map<string, number>} rank
 * @param {boolean} comparable @param {string} path @param {Report} report
 */
function auditVisual(capture, settings, rank, comparable, path, report) {
  const measures = [];
  const check = (value, at) => {
    if (!settings) return;
    const order = visualOrder(value, settings, rank);
    if (!order) report('invalid-boxes', at);
    else {
      measures.push(freeze({ path: at, readingOrder: order }));
      if (comparable) compare(rank, order, 'out-of-band-reorder', at, report);
    }
  };
  const boxes = own(capture, 'boxes');
  const frames = own(capture, 'frames');
  if (boxes !== undefined) {
    if (frames !== undefined) report('ambiguous-visual-evidence', path);
    else check(boxes, `${path}.boxes`);
  } else {
    const names = keys(frames);
    if (!names.length) report('missing-visual-evidence', `${path}.frames`);
    for (const name of names) {
      const widths = own(frames, name);
      const at = `${path}.frames${keyPath(name)}`;
      const sizes = keys(widths);
      if (!id(name) || !sizes.length) report('invalid-frame', at);
      for (const width of sizes) {
        const viewport = `${at}${keyPath(width)}`;
        if (!/^[1-9]\d*$/.test(width) || !Number.isSafeInteger(Number(width))) report('invalid-viewport', viewport);
        else check(own(own(widths, width), 'boxes'), `${viewport}.boxes`);
      }
    }
  }
  return freeze(measures);
}

/** @param {unknown} value @param {Map<string, number> | null} source
 * @param {Map<string, number> | null} observed @param {string} path @param {Report} report
 */
function auditFocus(value, source, observed, path, report) {
  const rows = list(value, (row) => {
    if (!record(row)) return null;
    const focusId = data(row, 'id');
    const ref = data(row, 'blockId');
    const blockId = ref === undefined ? focusId : ref;
    const tabindex = data(row, 'tabindex');
    return id(focusId) && id(blockId) ? { focusId, blockId, tabindex } : null;
  }, true);
  if (!rows || new Set(rows.map(({ focusId }) => focusId)).size !== rows.length) {
    report('invalid-focusables', path);
    return 0;
  }
  for (const [index, { focusId, blockId, tabindex }] of rows.entries()) {
    const at = `${path}[${index}]`;
    if ((source && !source.has(blockId)) || (observed && !observed.has(blockId))) {
      report('orphaned-focusable', at, { blockId, focusId });
    }
    const tab = typeof tabindex === 'string' && /^[+-]?\d+$/.test(tabindex.trim()) ? Number(tabindex) : tabindex;
    if (tab !== undefined && (!finite(tab) || !Number.isSafeInteger(tab))) {
      report('invalid-tabindex', `${at}.tabindex`, { blockId, focusId });
    } else if (typeof tab === 'number' && tab > 0) {
      report('positive-tabindex', `${at}.tabindex`, { blockId, focusId, tabindex: tab });
    }
  }
  return rows.length;
}

/** @param {unknown} options @returns {Settings | null} */
function readSettings(options) {
  if (!record(options)) return null;
  const direction = own(options, 'direction');
  const tolerance = own(options, 'rowTolerance');
  if (direction !== undefined && direction !== 'ltr' && direction !== 'rtl') return null;
  if (tolerance !== undefined && (!finite(tolerance) || tolerance < 0)) return null;
  return { direction: direction === 'rtl' ? direction : 'ltr', rowTolerance: finite(tolerance) ? tolerance : 0 };
}

/**
 * Grade one capture per surface against `source.reading_order`. Each `surfaces` capture has `reading_order`
 * (observed DOM order, or emitted block order in TUI) and `focusables` (possibly empty). Focusable rows carry
 * `id`, optional `blockId` (defaults to `id`), and optional `tabindex`. Web and email/mail carry `boxes` or
 * `frames[frame][width].boxes` in the judge measurement format. Options set pixel `rowTolerance` (0) and
 * horizontal `direction` ('ltr'). Metrics count reported violations; known geometry ties use capture order.
 * @param {unknown} bundle @param {unknown} options
 */
export function verifyReadingOrder(bundle, options = {}) {
  /** @type {Violation[]} */
  const violations = [];
  const settings = readSettings(options);
  const baseline = readingOrder(own(own(bundle, 'source'), 'reading_order'));
  const source = baseline && ranks(baseline);
  if (!baseline) {
    violations.push(freeze({ code: 'invalid-reading-order', path: 'source.reading_order', severity: 'error' }));
  }
  if (!settings) violations.push(freeze({ code: 'invalid-options', path: 'options', severity: 'error' }));
  const captures = own(bundle, 'surfaces');
  const email = own(captures, 'email');
  const mail = own(captures, 'mail');
  const entries = SURFACES.map((surface) => {
    const alias = surface === 'email' && email === undefined && mail !== undefined ? 'mail' : surface;
    const path = `surfaces.${alias}`;
    const before = violations.length;
    /** @type {Report} */
    const report = (code, at, details) => {
      violations.push(freeze({ code, path: at, severity: 'error', surface, ...details }));
    };
    const capture = own(captures, alias);
    if (surface === 'email' && email !== undefined && mail !== undefined) report('ambiguous-surface', path);
    if (!record(capture)) {
      report('missing-capture', path);
      return [surface, freeze({ ok: false, readingOrder: null, visualOrders: freeze([]), focusableCount: 0 })];
    }
    const order = readingOrder(own(capture, 'reading_order'));
    if (!order) report('invalid-reading-order', `${path}.reading_order`);
    else if (source) compare(source, order, 'reading-order-inversion', `${path}.reading_order`, report);
    const rank = ranks(order);
    const visuals = surface === 'tui' ? freeze([]) : auditVisual(capture, settings, rank, !!order, path, report);
    const focusableCount = auditFocus(own(capture, 'focusables'), source, order && rank, `${path}.focusables`, report);
    const ok = !!source && (surface === 'tui' || !!settings) && before === violations.length;
    return [surface, freeze({ ok, readingOrder: order && freeze(order), visualOrders: visuals, focusableCount })];
  });
  const surfaceSummary = freeze(Object.fromEntries(entries));
  const count = (code) => violations.filter((violation) => violation.code === code).length;
  const metrics = freeze({
    sourceBlocks: source?.size ?? 0,
    visualCaptures: SURFACES.reduce((total, surface) => total + surfaceSummary[surface].visualOrders.length, 0),
    inversions: count('reading-order-inversion'),
    visualReorders: count('out-of-band-reorder'),
    orphanedFocusables: count('orphaned-focusable'),
    positiveTabindexes: count('positive-tabindex'),
  });
  return freeze({ ok: violations.length === 0, violations: freeze(violations), metrics, surfaceSummary });
}
