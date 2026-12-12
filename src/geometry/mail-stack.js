import { isDataRecord } from '../model/intent.js';
import { TIER1_SURFACES } from '../model/surface-id.js';

/** @typedef {{ id: string, type?: string, interactive?: boolean, x: number, y: number,
 *   width: number, height: number }} Box */
/** @typedef {Readonly<import('../model/types.js').Finding>} Finding */

const { freeze, getOwnPropertyDescriptor, hasOwn } = Object;
const { id: EMAIL, legacyId: MAIL, viewports: [desktop, mobile] } = TIER1_SURFACES.email;
const MIN_MOBILE_WIDTH = 320;
const MAX_MOBILE_WIDTH = 414;
const MIN_TOUCH_SIZE = 44;
const ACTIONS = new Set(['action', 'button', 'cta', 'link']);

/** @param {unknown} value @param {string} path */
function record(value, path) {
  if (!isDataRecord(value) || Array.isArray(value)) throw new TypeError(`${path} must be a plain object`);
  return value;
}

/** @param {object} value @param {PropertyKey} key @param {string} path @returns {unknown} */
function own(value, key, path) {
  const entry = getOwnPropertyDescriptor(value, key);
  if (entry && !hasOwn(entry, 'value')) throw new TypeError(`${path} needs own data properties`);
  return entry?.value;
}

/** @param {unknown} value @param {string} path @param {boolean} [allowEmpty] @returns {Box[]} */
function boxes(value, path, allowEmpty = false) {
  const message = `${path} must be a dense standard array`;
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError(message);
  const length = /** @type {number} */ (own(value, 'length', path));
  if (!length && !allowEmpty) throw new TypeError(`${path} must contain at least one box`);
  if (length && (!hasOwn(value, 0) || !hasOwn(value, length - 1))) throw new TypeError(message);
  // Count actual keys before allocating a result or walking indices. Extra keys cannot stand in for holes.
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys.pop() !== 'length') throw new TypeError(message);
  return keys.map((key, i) => {
    if (key !== String(i)) throw new TypeError(message);
    const at = `${path}[${i}]`;
    const box = record(own(value, key, at), at);
    const field = (/** @type {string} */ name) => own(box, name, `${at}.${name}`);
    const id = field('id'), type = field('type'), interactive = field('interactive');
    if (typeof id !== 'string' || !id.trim()) throw new TypeError(`${at}.id must be a nonempty string`);
    if (type !== undefined && (typeof type !== 'string' || !type.trim())) {
      throw new TypeError(`${at}.type must be a nonempty string`);
    }
    if (interactive !== undefined && typeof interactive !== 'boolean') {
      throw new TypeError(`${at}.interactive must be a boolean`);
    }
    const x = pixels(field('x'), `${at}.x`), y = pixels(field('y'), `${at}.y`);
    const width = pixels(field('width'), `${at}.width`), height = pixels(field('height'), `${at}.height`);
    if (pixels(x + width, `${at} right edge`) <= x || pixels(y + height, `${at} bottom edge`) <= y) {
      throw new RangeError(`${at} needs positive extents`);
    }
    return { id, ...(typeof type === 'string' && { type }), ...(typeof interactive === 'boolean' && { interactive }),
      x, y, width, height };
  });
}

/** @param {unknown} value @param {string} path */
function pixels(value, path) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new RangeError(`${path} must be a finite nonnegative pixel measurement`);
  }
  return Math.max(0, value);
}

/** @param {unknown} options @param {number} defaultWidth */
function settings(options, defaultWidth) {
  const data = record(options, 'options');
  const width = own(data, 'mobileWidth', 'options.mobileWidth'), spacing = own(data, 'gap', 'options.gap');
  const mobileWidth = width === undefined ? defaultWidth : pixels(width, 'mobileWidth');
  if (mobileWidth < MIN_MOBILE_WIDTH || mobileWidth > MAX_MOBILE_WIDTH) {
    throw new RangeError(`mobileWidth must be ${MIN_MOBILE_WIDTH} to ${MAX_MOBILE_WIDTH}px`);
  }
  const gap = spacing === undefined ? undefined : pixels(spacing, 'gap');
  if (gap === 0) throw new RangeError('gap must be positive');
  return { mobileWidth, gap };
}

/** @param {Box} box */
function isTarget(box) {
  return (hasOwn(box, 'interactive') && box.interactive === true) || (hasOwn(box, 'type') && ACTIONS.has(box.type));
}

/** @param {Box[]} blocks */
function desktopRanks(blocks) {
  const ranks = new Map(blocks.map(({ id }, i) => [id, i]));
  if (ranks.size !== blocks.length) throw new TypeError('desktop blocks need unique IDs');
  if (blocks.some(({ x, width }) => x + width > desktop.width)) throw new RangeError('block exceeds the desktop sheet');
  return ranks;
}

/** Sweep from left to right. A tree indexed by top edge stores the largest active bottom edge.
 * @param {Box[]} blocks
 */
function desktopOverlap(blocks) {
  const edges = [...new Set(blocks.flatMap(({ y, height }) => [y, y + height]))].sort((a, b) => a - b);
  const ranks = new Map(edges.map((edge, i) => [edge, i]));
  const size = edges.length;
  const tree = new Float64Array(size * 2);
  const edgesX = blocks.flatMap(({ x, y, width, height }, index) => [
    { x, y, bottom: y + height, entry: true, index }, { x: x + width, y, bottom: 0, entry: false, index },
  ]).sort((a, b) => a.x - b.x || Number(a.entry) - Number(b.entry));

  for (const { y, bottom, entry, index } of edgesX) {
    if (entry) {
      // Query active rectangles starting above this bottom edge. Touching edges are allowed.
      let left = size, right = size + ranks.get(bottom);
      while (left < right) {
        if (left % 2 && tree[left++] > y) return index;
        if (right % 2 && tree[--right] > y) return index;
        left = Math.floor(left / 2);
        right = Math.floor(right / 2);
      }
    }
    // Active rectangles sharing a top edge would already have triggered the query.
    let slot = size + ranks.get(y);
    tree[slot] = bottom;
    while (slot > 1) {
      slot = Math.floor(slot / 2);
      tree[slot] = Math.max(tree[slot * 2], tree[slot * 2 + 1]);
    }
  }
  return -1;
}

/** @param {Finding[]} findings @param {string} code @param {string} path @param {string} message */
function add(findings, code, path, message) {
  findings.push(freeze({ code, path, message }));
}

/** @param {Finding[]} findings */
const verdict = (findings) => freeze({ ok: findings.length === 0, findings: freeze(findings) });

/** @param {Box[]} stack @param {(index: number, y: number, bottom: number) => void} visit */
function visitSeams(stack, visit) {
  const indexes = stack.map((_, i) => i).sort((a, b) => stack[a].y - stack[b].y);
  let bottom = -Infinity;
  for (const index of indexes) {
    const { y, height } = stack[index];
    visit(index, y, bottom);
    bottom = Math.max(bottom, y + height);
  }
}

/**
 * Reflow measured boxes from docState.surfaces.email.blocks (or surfaces.mail.blocks) in authored order.
 * Boxes use sheet-relative pixels. The mobile view defaults to the Tier-1 preset with an 8px gap.
 * Each mobile box fills the width and interactive boxes grow to at least 44px tall.
 * @param {unknown} docState @param {unknown} [options]
 */
export function solveMailStack(docState, options = {}) {
  const surfaces = record(own(record(docState, 'docState'), 'surfaces', 'docState'), 'surfaces');
  if (hasOwn(surfaces, EMAIL) && hasOwn(surfaces, MAIL)) throw new TypeError('surfaces cannot contain email and mail');
  const email = record(own(surfaces, hasOwn(surfaces, MAIL) ? MAIL : EMAIL, 'surfaces'), 'email');
  const desktopBlocks = boxes(own(email, 'blocks', 'email'), 'desktopBlocks');
  desktopRanks(desktopBlocks);
  if (desktopOverlap(desktopBlocks) !== -1) throw new RangeError('desktop blocks overlap');
  const { mobileWidth, gap = 8 } = settings(options, mobile.width);
  let y = 0, contentHeight = 0;
  const mobileStack = desktopBlocks.map((block, index) => {
    if (index) {
      y = pixels(contentHeight + gap, 'mobile top edge');
      if (y <= contentHeight) throw new RangeError('mobile gap is below coordinate precision');
    }
    const height = isTarget(block) ? Math.max(MIN_TOUCH_SIZE, block.height) : block.height;
    contentHeight = pixels(y + height, 'mobile bottom edge');
    if (contentHeight <= y) throw new RangeError('mobile height is below coordinate precision');
    return freeze({ ...block, x: 0, y, width: mobileWidth, height });
  });
  return freeze({ surface: EMAIL, desktopWidth: desktop.width, mobileWidth, gap, contentHeight,
    desktopBlocks: freeze(desktopBlocks.map((block) => freeze(block))), mobileStack: freeze(mobileStack) });
}

/** Check authored sequence, vertical order, and separation on both surfaces.
 * @param {unknown} desktopBlocks @param {unknown} mobileStack
 */
export function verifyMailStackOrder(desktopBlocks, mobileStack) {
  const source = boxes(desktopBlocks, 'desktopBlocks'), stack = boxes(mobileStack, 'mobileStack', true);
  const ranks = desktopRanks(source), seen = new Set();
  /** @type {Finding[]} */ const findings = [];
  const overlap = desktopOverlap(source);
  if (overlap !== -1) add(findings, 'desktop-overlap', `desktopBlocks[${overlap}]`, 'Desktop boxes overlap.');
  let lastRank = -1, lastY = -1;
  stack.forEach(({ id, y }, index) => {
    const path = `mobileStack[${index}]`, rank = ranks.get(id);
    if (rank === undefined) add(findings, 'unexpected-block', path, 'Mobile box has no desktop counterpart.');
    if (seen.has(id)) add(findings, 'duplicate-block', path, 'Mobile box repeats a block ID.');
    if (rank < lastRank || y < lastY) add(findings, 'reading-order', path, 'Mobile order differs from desktop.');
    if (rank !== undefined) lastRank = Math.max(rank, lastRank);
    lastY = Math.max(y, lastY);
    seen.add(id);
  });
  source.forEach(({ id }, index) => {
    if (!seen.has(id)) add(findings, 'missing-block', `desktopBlocks[${index}]`, 'Desktop block is missing on mobile.');
  });
  visitSeams(stack, (index, y, bottom) => {
    if (y < bottom) add(findings, 'mobile-overlap', `mobileStack[${index}]`, 'Mobile boxes overlap vertically.');
  });
  return verdict(findings);
}

/** Audit mobile hit boxes. Set mobileWidth to check a specific viewport and gap to require a larger separation.
 * @param {unknown} stack @param {unknown} [options]
 */
export function auditMailTouchTargets(stack, options = {}) {
  const { mobileWidth, gap = 0 } = settings(options, MAX_MOBILE_WIDTH);
  const blocks = boxes(stack, 'mobileStack');
  /** @type {Finding[]} */ const findings = [];
  blocks.forEach((box, index) => {
    const { x, width, height } = box, path = `mobileStack[${index}]`;
    if (x + width > mobileWidth) add(findings, 'mobile-overflow', path, 'Box exceeds the mobile viewport.');
    if (!isTarget(box)) return;
    if (width < MIN_TOUCH_SIZE) add(findings, 'touch-width', path, 'Target is narrower than 44px.');
    if (height < MIN_TOUCH_SIZE) add(findings, 'touch-height', path, 'Target is shorter than 44px.');
  });
  visitSeams(blocks, (index, y, bottom) => {
    if (y <= bottom || y < bottom + gap) {
      add(findings, 'touch-gap', `mobileStack[${index}]`, 'Mobile boxes need more vertical separation.');
    }
  });
  return verdict(findings);
}
