import { gaps } from '../geometry/gaps.js';
import { fieldPath, isRecord } from '../model/binding.js';

/** @typedef {'use-stage-2' | 'refine-stage-2' | 'rollback-to-stage-1'} Decision */
/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */
/** @typedef {Rect & { content_w: number, content_h: number }} Box */
/** @typedef {{ field: string, [key: string]: unknown }} Binding */
/** @typedef {{ id: string, box: Box, emphasis?: number, legible?: boolean, bindings?: readonly Binding[] }} Block */
/** @typedef {{ id: string, form: string, box: Rect, native?: boolean, background?: boolean }} Flourish */
/** @typedef {{ width: number, height: number, unitAspect?: number, blocks: readonly Block[], legible?: boolean,
 *   bindings?: readonly Binding[], flourishes?: readonly Flourish[] }} Snapshot */
/** @typedef {'web' | 'projection'} Side */
/** @typedef {{ check: string, code: string, side: Side, blockId?: string, field?: string }} Issue */

const KIN = /** @type {const} */ (['sheet', 'wide', 'compact']);
/** @typedef {(typeof KIN)[number]} Kin */
const positive = (value) => Number.isFinite(value) && value > 0;
const named = (value) => typeof value === 'string' && value.trim().length > 0;

/** @param {Issue[]} issues @param {Side} side */
function reporter(issues, side) {
  /** @param {string} check @param {string} code @param {string} [blockId] @param {string} [field] */
  return (check, code, blockId, field) => issues.push({ check, code, side,
    ...(blockId !== undefined && { blockId }), ...(field !== undefined && { field }) });
}

/** @param {Rect} box */
function validRect(box) {
  return box && Number.isFinite(box.x) && Number.isFinite(box.y) && positive(box.w) && positive(box.h);
}

/** @param {Rect} box @param {Snapshot} snapshot */
function inside(box, snapshot) {
  return box.x >= 0 && box.y >= 0 && box.x + box.w <= snapshot.width && box.y + box.h <= snapshot.height;
}

/** @param {Rect} box @returns {[number, number, number, number]} */
const edges = ({ x, y, w, h }) => [y, x, y + h, x + w];
/** @param {Rect} a @param {Rect} b */
function overlaps(a, b) {
  const { row, col } = gaps(edges(a), edges(b));
  return !row && !col;
}

function sameData(a, b) {
  if (a === b) return true;
  if (!(Array.isArray(a) && Array.isArray(b)) && !(isRecord(a) && isRecord(b))) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameData(a[key], b[key]));
}

/** @param {readonly Binding[]} rows @param {ReturnType<typeof reporter>} report @param {string} [id] */
function bindings(rows, report, id) {
  /** @type {Map<string, Binding>} */
  const fields = new Map();
  if (rows === undefined) return fields;
  if (!Array.isArray(rows)) report('bindings', 'invalid-bindings', id);
  else for (const row of rows) {
    const field = row?.field;
    if (!fieldPath(field)) report('bindings', 'invalid-binding', id);
    else if (fields.has(field)) report('bindings', 'duplicate-binding', id, field);
    else fields.set(field, row);
  }
  return fields;
}

/** @param {readonly Binding[]} a @param {readonly Binding[]} b @param {Issue[]} issues @param {string} [id] */
function compareBindings(a, b, issues, id) {
  const report = reporter(issues, 'projection');
  const web = bindings(a, reporter(issues, 'web'), id);
  const target = bindings(b, report, id);
  for (const field of new Set([...web.keys(), ...target.keys()])) {
    if (sameData(web.get(field), target.get(field))) continue;
    const code = !target.has(field) ? 'missing-binding' : !web.has(field) ? 'added-binding' : 'changed-binding';
    report('bindings', code, id, field);
  }
}

/** @param {Snapshot} snapshot @param {Side} side @param {Issue[]} issues */
function inspect(snapshot, side, issues) {
  /** @type {Map<string, Block>} */
  const blocks = new Map();
  const report = reporter(issues, side);
  const { width, height, unitAspect = 1, blocks: rows, legible } = snapshot ?? {};
  const aspect = (width / height) * unitAspect;
  const sized = [width, height, unitAspect, aspect].every(positive);
  const list = Array.isArray(rows) ? rows : [];
  if (!sized || !list.length) report('legibility', 'incomplete-snapshot');
  if (legible === false) report('legibility', 'unreadable-snapshot');
  for (const block of list) {
    if (!named(block?.id) || blocks.has(block.id)) {
      report('reading-order', 'invalid-block-id');
      continue;
    }
    const { box, id: blockId } = block;
    blocks.set(blockId, block);
    if (!validRect(box) || !positive(box.content_w) || !positive(box.content_h)) {
      report('legibility', 'invalid-content-box', blockId);
    } else if ((sized && !inside(box, snapshot)) || box.content_w > box.w || box.content_h > box.h) {
      report('legibility', 'clipped-content', blockId);
    }
    if (block.legible === false) report('legibility', 'unreadable-content', blockId);
  }
  const boxes = [...blocks.values()].filter(({ box }) => validRect(box));
  for (const [i, block] of boxes.entries()) {
    if (boxes.slice(0, i).some(({ box }) => overlaps(box, block.box))) {
      report('legibility', 'overlapping-content', block.id);
    }
  }
  return { blocks, aspect: sized ? aspect : null };
}

function compareOrder(web, target, issues) {
  const order = [...web.keys()];
  const projected = [...target.keys()];
  const issue = reporter(issues, 'projection');
  const report = (code, id) => issue('reading-order', code, id);
  for (const id of order) if (!target.has(id)) report('missing-block', id);
  for (const id of projected) if (!web.has(id)) report('added-block', id);
  const shared = order.filter((id) => target.has(id));
  projected.filter((id) => web.has(id)).forEach((id, i) => {
    if (shared[i] !== id) report('changed-order', id);
  });
  shared.slice(1).forEach((id, i) => {
    const prev = shared[i];
    if (!precedes(web.get(id).box, web.get(prev).box) && precedes(target.get(id).box, target.get(prev).box)) {
      report('reversed-visual-order', id);
    }
  });
  return { web: order, projection: projected, preserved: !issues.some(({ check }) => check === 'reading-order') };
}

/** @param {Rect} a @param {Rect} b */
function precedes(a, b) {
  if (!validRect(a) || !validRect(b)) return false;
  const { row, col } = gaps(edges(a), edges(b));
  return row ? a.y < b.y : !!col && a.x < b.x;
}

function focus(blocks, snapshot) {
  return [...blocks.values()].filter(({ box }) => validRect(box)).map(({ id, box, emphasis }) => ({
    id, weight: Number.isFinite(emphasis) && emphasis >= 0 && emphasis <= 1
      ? emphasis : (box.w / snapshot.width) * (box.h / snapshot.height),
  })).sort((a, b) => b.weight - a.weight);
}

function rhythm(blocks, snapshot) {
  const order = [...blocks.values()];
  return order.slice(1).map(({ id, box }, i) => {
    const { id: after, box: prev } = order[i];
    if (!validRect(box) || !validRect(prev)) return { after, before: id, gap: null };
    const { row, col } = gaps(edges(prev), edges(box));
    return { after, before: id, gap: row ? row.n / snapshot.height : col ? col.n / snapshot.width : null };
  });
}

/** @param {readonly Flourish[]} rows @param {ReturnType<typeof reporter>} report */
function readFlourishes(rows, report) {
  /** @type {Map<string, Flourish>} */
  const art = new Map();
  if (rows === undefined) return art;
  if (!Array.isArray(rows)) report('legibility', 'invalid-flourishes');
  else for (const item of rows) {
    if (!named(item?.id) || !named(item.form) || art.has(item.id) || !validRect(item.box)) {
      report('legibility', 'invalid-flourish');
    } else art.set(item.id, item);
    if (item && Object.hasOwn(item, 'bindings')) report('bindings', 'bound-flourish', item.id);
  }
  return art;
}

function compareFlourishes(web, projection, target, issues) {
  const report = reporter(issues, 'projection');
  const source = readFlourishes(web?.flourishes, reporter(issues, 'web'));
  const projected = readFlourishes(projection?.flourishes, report);
  const content = [...target.values()].filter(({ box }) => validRect(box));
  return [...new Set([...source.keys(), ...projected.keys()])].map((id) => {
    const item = projected.get(id);
    if (!item) return { id, decision: 'omit-cleanly', reason: 'removed' };
    const covered = item.background === true ? [] : content.filter(({ box }) => overlaps(item.box, box));
    for (const block of covered) report('legibility', 'flourish-obscures-content', block.id);
    if (covered.length) return { id, decision: 'omit-cleanly', reason: 'obscures-content' };
    if (!inside(item.box, projection)) return { id, decision: 'omit-cleanly', reason: 'out-of-frame' };
    if (item.native === false) return { id, decision: 'omit-cleanly', reason: 'unsuited-to-medium' };
    if (source.has(id) && item.form !== source.get(id).form) {
      return { id, decision: 'reinterpret', reason: 'adapted-form' };
    }
    return { id, decision: 'keep', reason: source.has(id) ? 'retained-form' : 'native-addition' };
  });
}

/** @param {Kin} kin */
function compare(kin, web, projection) {
  /** @type {Issue[]} */
  const issues = [];
  const source = inspect(web, 'web', issues);
  const target = inspect(projection, 'projection', issues);
  const readingOrder = compareOrder(source.blocks, target.blocks, issues);
  compareBindings(web?.bindings, projection?.bindings, issues);
  for (const id of new Set([...source.blocks.keys(), ...target.blocks.keys()])) {
    compareBindings(source.blocks.get(id)?.bindings, target.blocks.get(id)?.bindings, issues, id);
  }

  const aspect = { web: source.aspect, projection: target.aspect, preserved: false };
  if (aspect.web !== null && aspect.projection !== null) {
    aspect.preserved = Math.max(aspect.web, aspect.projection) / Math.min(aspect.web, aspect.projection) <= 1.25;
  }
  const webFocus = source.aspect === null ? [] : focus(source.blocks, web);
  const targetFocus = target.aspect === null ? [] : focus(target.blocks, projection);
  const weights = new Map(targetFocus.map(({ id, weight }) => [id, weight]));
  // Near ties on Web leave room for different emphasis on the target.
  const hierarchy = webFocus.every(({ id, weight }, i) => webFocus.slice(i + 1).every((lower) =>
    weight - lower.weight < 0.05 || weights.get(id) > weights.get(lower.id)));
  const focalHierarchy = { web: webFocus, projection: targetFocus, preserved: readingOrder.preserved && hierarchy };

  const webRhythm = source.aspect === null ? [] : rhythm(source.blocks, web);
  const targetRhythm = target.aspect === null ? [] : rhythm(target.blocks, projection);
  const pacing = webRhythm.every(({ gap }, i) => {
    const next = targetRhythm[i]?.gap;
    return gap != null && next != null && Math.abs(gap - next) <= Math.max(0.02, gap / 2);
  });
  const whitespaceRhythm = { web: webRhythm, projection: targetRhythm,
    preserved: readingOrder.preserved && pacing };
  const flourishes = compareFlourishes(web, projection, target.blocks, issues);
  const refine = !aspect.preserved || !focalHierarchy.preserved || !whitespaceRhythm.preserved ||
    flourishes.some(({ decision, reason }) => decision === 'omit-cleanly' && reason !== 'removed');
  /** @type {Decision} */
  const decision = issues.length ? 'rollback-to-stage-1' : refine ? 'refine-stage-2' : 'use-stage-2';
  return { kin, decision, aspect, focalHierarchy, whitespaceRhythm, readingOrder, flourishes, issues };
}

/**
 * Compare JSON captures for Email sheet, wide TUI and compact flow. unitAspect is unit width / height.
 * Blocks follow authored order. Bindings carry attachment and value. Emphasis uses [0,1] or box area share.
 * False legible flags carry other measured failures. Field-free background flourishes may overlap content.
 * @param {Record<Kin, Snapshot>} web @param {Record<Kin, Snapshot>} projections
 */
export function evaluateTasteComparison(web, projections) {
  const comparisons = KIN.map((kin) => compare(kin, web?.[kin], projections?.[kin]));
  const decisions = comparisons.map(({ decision }) => decision);
  const decision = decisions.includes('rollback-to-stage-1') ? 'rollback-to-stage-1'
    : decisions.includes('refine-stage-2') ? 'refine-stage-2' : 'use-stage-2';
  return { decision, comparisons };
}
