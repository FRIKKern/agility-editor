/** @typedef {{ x: number, y: number, cols: number, rows: number }} CellRect */
/** @typedef {Readonly<CellRect & { id: string }>} PositionedPane */
/** @typedef {{ minCols: number, minRows: number }} Minimum */
/** @typedef {Minimum & { kind: 'pane', id: string }} Pane */
/** @typedef {{ kind: 'split', axis: 'cols' | 'rows', ratio: number }} Split */
/** @typedef {Pane | (Split & Minimum & { first: Layout, second: Layout })} Layout */
/** @typedef {Readonly<{ code: 'cell-overflow', pane: number } | {
 *   code: 'pane-overlap', pane: number, otherPane: number }>} Finding */

const BORDER = 1;
const GAP = 1;
const STACK_BELOW = 80;

export const TUI_GRID_VIEWPORTS = Object.freeze([
  Object.freeze({ cols: 80, rows: 24 }),
  Object.freeze({ cols: 100, rows: 30 }),
  Object.freeze({ cols: 120, rows: 40 }),
  Object.freeze({ cols: 160, rows: 50 }),
]);

/** @param {unknown} value @param {string} name */
function record(value, name) {
  if (value !== null && typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) return value;
  }
  throw new TypeError(`${name} must be a plain object`);
}

/** @param {object} source @param {string | number} key @param {unknown} [fallback] @returns {unknown} */
function data(source, key, fallback) {
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  if (descriptor === undefined) return fallback;
  if (!Object.hasOwn(descriptor, 'value')) throw new TypeError(`${key} must be an own data property`);
  return descriptor.value === undefined ? fallback : descriptor.value;
}

/** @param {unknown} value @param {string} name */
function array(value, name) {
  if (Array.isArray(value)) {
    const prototype = Object.getPrototypeOf(value);
    if (prototype === Array.prototype || prototype === null) return value;
  }
  throw new TypeError(`${name} must be a plain array`);
}

/** @param {unknown} value @param {string} name @param {number} min */
function whole(value, name, min) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${name} must be a whole cell count of at least ${min}`);
  }
  return value;
}

/** @param {unknown} viewport @returns {CellRect} */
function contentBounds(viewport) {
  const source = record(viewport, 'viewport');
  const min = BORDER * 2 + 1;
  return { x: BORDER, y: BORDER, cols: whole(data(source, 'cols'), 'cols', min) - BORDER * 2,
    rows: whole(data(source, 'rows'), 'rows', min) - BORDER * 2 };
}

/** @param {object} node @param {Set<string>} ids @returns {Pane} */
function readPane(node, ids) {
  const id = data(node, 'id');
  if (typeof id !== 'string' || !id.trim() || ids.has(id)) {
    throw new TypeError('panes need unique, nonempty ids');
  }
  ids.add(id);
  const minCols = whole(data(node, 'minCols', 1), 'minCols', 1);
  const minRows = whole(data(node, 'minRows', 1), 'minRows', 1);
  return { kind: 'pane', id, minCols, minRows };
}

/** @param {Split} split @param {Layout} first @param {Layout} second @returns {Layout} */
function join(split, first, second) {
  const { axis } = split;
  return { ...split, first, second,
    minCols: axis === 'cols' ? first.minCols + GAP + second.minCols : Math.max(first.minCols, second.minCols),
    minRows: axis === 'rows' ? first.minRows + GAP + second.minRows : Math.max(first.minRows, second.minRows) };
}

/** @param {unknown} layout @param {CellRect} bounds @param {boolean} stacked */
function prepare(layout, bounds, stacked) {
  /** @type {(Pane | Split | null)[]} */ const nodes = [];
  /** @type {string[]} */ const collapsed = [];
  const pending = [layout];
  const seen = new Set();
  const ids = new Set();
  let rowsLeft = bounds.rows;
  // Read leaves in display order so earlier panes have first claim on the narrow row budget.
  while (pending.length) {
    const node = record(pending.pop(), 'layout node');
    if (seen.has(node)) throw new TypeError('layout must be a tree');
    seen.add(node);
    const axis = data(node, 'axis');
    if (axis === undefined) {
      const pane = readPane(node, ids);
      if (stacked && (pane.minCols > bounds.cols || pane.minRows > rowsLeft)) {
        collapsed.push(pane.id);
        nodes.push(null);
      } else {
        if (stacked) rowsLeft -= pane.minRows + GAP;
        nodes.push(pane);
      }
      continue;
    }
    if (axis !== 'cols' && axis !== 'rows') throw new TypeError('split axis must be cols or rows');
    const ratio = data(node, 'ratio', 0.5);
    if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio < 0 || ratio > 1) {
      throw new RangeError('split ratio must be between 0 and 1');
    }
    const children = array(data(node, 'children'), 'split children');
    if (data(children, 'length') !== 2) throw new TypeError('a split needs exactly two children');
    const first = data(children, 0), second = data(children, 1);
    pending.push(second, first);
    nodes.push({ kind: 'split', axis: stacked ? 'rows' : axis, ratio });
  }

  /** @type {(Layout | null)[]} */ const subtrees = [];
  // Resolve subtree minimums from the leaves up. A single surviving child inherits its parent's whole rectangle.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node?.kind === 'split') {
      const first = subtrees.pop(), second = subtrees.pop();
      subtrees.push(first && second ? join(node, first, second) : first ?? second ?? null);
    } else {
      subtrees.push(node);
    }
  }
  return { root: subtrees[0], collapsed };
}

/** Round the decimal ratio to the nearest cell, with half-cell ties going to the first child.
 * @param {number} span @param {number} ratio
 */
function firstShare(span, ratio) {
  const [coefficient, exponent = '0'] = ratio.toString().split('e');
  const [integer, fraction = ''] = coefficient.split('.');
  const divisor = 10n ** BigInt(fraction.length - Number(exponent));
  const product = BigInt(span) * BigInt(integer + fraction);
  return Number((product + divisor / 2n) / divisor);
}

/** @param {Layout | null} root @param {CellRect} bounds */
function place(root, bounds) {
  /** @type {PositionedPane[]} */ const panes = [];
  const pending = root ? [{ node: root, rect: bounds }] : [];
  while (pending.length) {
    const { node, rect } = pending.pop();
    if (node.kind === 'pane') {
      panes.push(Object.freeze({ id: node.id, ...rect }));
    } else {
      const { axis, first, second, ratio } = node;
      const origin = axis === 'cols' ? 'x' : 'y';
      const min = axis === 'cols' ? 'minCols' : 'minRows';
      const span = rect[axis] - GAP;
      const size = Math.max(first[min], Math.min(span - second[min], firstShare(span, ratio)));
      pending.push({ node: second, rect: { ...rect, [origin]: rect[origin] + size + GAP, [axis]: span - size } },
        { node: first, rect: { ...rect, [axis]: size } });
    }
  }
  return Object.freeze(panes);
}

/**
 * Lay out a pane { id, minCols?, minRows? } or a binary split { axis, ratio?, children: [first, second] }.
 * The viewport is { cols, rows }, at least 3 by 3. Rectangles are zero-based and end-exclusive inside a one-cell frame.
 * Splits divide columns or rows after reserving one shared gap cell. Ratio defaults to 0.5 and sets the first share.
 * Pane minimums default to one cell and constrain the whole enclosing subtree. At 80+ columns, minima must fit.
 * Below 80 columns every split divides rows. Panes that cannot fit their minima collapse in input order.
 * Visible panes and collapsed IDs retain their respective layout order.
 * @param {unknown} viewport @param {unknown} layout
 */
export function computeTuiGrid(viewport, layout) {
  const bounds = contentBounds(viewport);
  const stacked = bounds.cols + BORDER * 2 < STACK_BELOW;
  const { root, collapsed } = prepare(layout, bounds, stacked);
  if (root && (root.minCols > bounds.cols || root.minRows > bounds.rows)) {
    throw new RangeError('pane minimums exceed available terminal cells');
  }
  const mode = collapsed.length ? 'collapsed' : stacked ? 'stacked' : 'grid';
  return Object.freeze({ mode, panes: place(root, bounds), collapsed: Object.freeze(collapsed) });
}

/** @param {unknown} value @returns {CellRect} */
function readRect(value) {
  const pane = record(value, 'pane');
  const x = whole(data(pane, 'x'), 'x', Number.MIN_SAFE_INTEGER);
  const y = whole(data(pane, 'y'), 'y', Number.MIN_SAFE_INTEGER);
  return { x, y, cols: whole(data(pane, 'cols'), 'cols', 1), rows: whole(data(pane, 'rows'), 'rows', 1) };
}

/** Report rectangles outside the content frame and intersecting pairs by zero-based input index.
 * Edge and corner contact are valid. Every intersecting pair is reported once.
 * @param {unknown} viewport @param {unknown} panes
 */
export function validateTuiPanes(viewport, panes) {
  const bounds = contentBounds(viewport);
  const source = array(panes, 'panes');
  const length = whole(data(source, 'length'), 'pane count', 0);
  const rects = [];
  /** @type {Finding[]} */ const findings = [];
  for (let pane = 0; pane < length; pane++) {
    const { x, y, cols, rows } = readRect(data(source, pane));
    const right = x + cols, bottom = y + rows;
    if (x < bounds.x || y < bounds.y || right > bounds.x + bounds.cols || bottom > bounds.y + bounds.rows) {
      findings.push(Object.freeze({ code: 'cell-overflow', pane }));
    }
    for (let otherPane = 0; otherPane < pane; otherPane++) {
      const other = rects[otherPane];
      if (x < other.right && right > other.x && y < other.bottom && bottom > other.y) {
        findings.push(Object.freeze({ code: 'pane-overlap', pane, otherPane }));
      }
    }
    rects.push({ x, y, right, bottom });
  }
  return Object.freeze(findings);
}
