// Compares Web captures with their Email, wide TUI and compact projections. Both arguments are read once per call as
// own data (taste-compare-read.js): no getter, setter, Object.prototype key or proxy trap of the caller's runs or
// supplies a box, a block or a binding. The comparison runs on plain copies with built-ins taken at load.
import {
  append, boxed, bindings, finite, gaps, holds, inside, inspect, lookup, newIndex, overlaps, readFlourishes, rec,
  reporter, sameData, store, validRect,
} from './taste-compare-parts.js';
import { apply, copyOf, field, readCall } from './taste-compare-read.js';

const max = Math.max, min = Math.min, abs = Math.abs, sort = Array.prototype.sort;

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
/** @typedef {import('./taste-compare-parts.js').Data} Data */
/** @template V @typedef {import('./taste-compare-parts.js').Index<V>} Index */

const KIN = /** @type {const} */ (['sheet', 'wide', 'compact']);
/** @typedef {(typeof KIN)[number]} Kin */

/** The keys of both indexes, each once, in the order they came. @param {Index<unknown>} a @param {Index<unknown>} b */
function union(a, b) {
  /** @type {Index<true>} */ const out = newIndex();
  for (let i = 0; i < a.keys.length; i += 1) store(out, a.keys[i], true);
  for (let i = 0; i < b.keys.length; i += 1) store(out, b.keys[i], true);
  return out.keys;
}

/** @param {unknown} a @param {unknown} b @param {Issue[]} issues @param {string} [id] */
function compareBindings(a, b, issues, id) {
  const report = reporter(issues, 'projection');
  const web = bindings(a, reporter(issues, 'web'), id), target = bindings(b, report, id), fields = union(web, target);
  for (let i = 0; i < fields.length; i += 1) {
    const name = fields[i];
    if (sameData(lookup(web, name), lookup(target, name))) continue;
    const code = !holds(target, name) ? 'missing-binding' : !holds(web, name) ? 'added-binding' : 'changed-binding';
    report('bindings', code, id, name);
  }
}

/** @param {unknown} a @param {unknown} b */
function precedes(a, b) {
  if (!validRect(a) || !validRect(b)) return false;
  const { row, col } = gaps(a, b);
  return row ? rec(a).y < rec(b).y : !!col && rec(a).x < rec(b).x;
}

/** @param {Index<Data>} web @param {Index<Data>} target @param {Issue[]} issues */
function compareOrder(web, target, issues) {
  /** @type {string[]} */ const order = [], projected = [], shared = [], kept = [];
  const issue = reporter(issues, 'projection');
  const report = (/** @type {string} */ code, /** @type {string} */ id) => issue('reading-order', code, id);
  for (let i = 0; i < web.keys.length; i += 1) append(order, web.keys[i]);
  for (let i = 0; i < target.keys.length; i += 1) append(projected, target.keys[i]);
  for (let i = 0; i < order.length; i += 1) if (!holds(target, order[i])) report('missing-block', order[i]);
  for (let i = 0; i < projected.length; i += 1) if (!holds(web, projected[i])) report('added-block', projected[i]);
  for (let i = 0; i < order.length; i += 1) if (holds(target, order[i])) append(shared, order[i]);
  for (let i = 0; i < projected.length; i += 1) if (holds(web, projected[i])) append(kept, projected[i]);
  for (let i = 0; i < kept.length; i += 1) {
    if (i >= shared.length || shared[i] !== kept[i]) report('changed-order', kept[i]);
  }
  for (let i = 1; i < shared.length; i += 1) {
    const id = shared[i], prev = shared[i - 1];
    const box = (/** @type {Index<Data>} */ side, /** @type {string} */ key) => rec(lookup(side, key)).box;
    if (!precedes(box(web, id), box(web, prev)) && precedes(box(target, id), box(target, prev))) {
      report('reversed-visual-order', id);
    }
  }
  let preserved = true;
  for (let i = 0; i < issues.length; i += 1) if (issues[i].check === 'reading-order') preserved = false;
  return { web: order, projection: projected, preserved };
}

/** A sized capture's width and height; only a capture with a positive number for each is ever sized.
 * @param {Data} snapshot */
const size = (snapshot) => ({ w: /** @type {number} */ (snapshot.width), h: /** @type {number} */ (snapshot.height) });

/** @param {Index<Data>} blocks @param {Data} snapshot */
function focus(blocks, snapshot) {
  /** @type {{ id: string, weight: number }[]} */ const out = [];
  const boxes = boxed(blocks);
  for (let i = 0; i < boxes.length; i += 1) {
    const { id, box, emphasis } = boxes[i], b = /** @type {Rect} */ (box), s = size(snapshot);
    append(out, { id: /** @type {string} */ (id), weight: finite(emphasis) && emphasis >= 0 && emphasis <= 1
      ? emphasis : (b.w / s.w) * (b.h / s.h) });
  }
  return apply(sort, out, [(/** @type {{ weight: number }} */ a, /** @type {{ weight: number }} */ b) =>
    b.weight - a.weight]);
}

/** @param {Index<Data>} blocks @param {Data} snapshot */
function rhythm(blocks, snapshot) {
  /** @type {{ after: string, before: string, gap: number | null }[]} */ const out = [];
  for (let i = 1; i < blocks.keys.length; i += 1) {
    const before = blocks.keys[i], after = blocks.keys[i - 1];
    const box = rec(lookup(blocks, before)).box, prev = rec(lookup(blocks, after)).box;
    if (!validRect(box) || !validRect(prev)) {
      append(out, { after, before, gap: null });
      continue;
    }
    const { row, col } = gaps(prev, box), s = size(snapshot);
    append(out, { after, before, gap: row ? row.n / s.h : col ? col.n / s.w : null });
  }
  return out;
}

/** @param {Data} web @param {Data} projection @param {Index<Data>} target @param {Issue[]} issues */
function compareFlourishes(web, projection, target, issues) {
  const report = reporter(issues, 'projection');
  const source = readFlourishes(web.flourishes, reporter(issues, 'web'));
  const projected = readFlourishes(projection.flourishes, report);
  const content = boxed(target), ids = union(source, projected);
  /** @type {{ id: string, decision: string, reason: string }[]} */ const out = [];
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i], item = lookup(projected, id);
    let covered = 0;
    if (item && item.background !== true) {
      for (let j = 0; j < content.length; j += 1) {
        if (!overlaps(item.box, content[j].box)) continue;
        report('legibility', 'flourish-obscures-content', content[j].id);
        covered += 1;
      }
    }
    const reason = !item ? 'removed' : covered ? 'obscures-content' : !inside(item.box, projection) ? 'out-of-frame'
      : item.native === false ? 'unsuited-to-medium'
      : holds(source, id) && item.form !== rec(lookup(source, id)).form ? 'adapted-form'
      : holds(source, id) ? 'retained-form' : 'native-addition';
    const decision = reason === 'adapted-form' ? 'reinterpret'
      : reason === 'retained-form' || reason === 'native-addition' ? 'keep' : 'omit-cleanly';
    append(out, { id, decision, reason });
  }
  return out;
}

/** @param {Kin} kin @param {unknown} webCopy @param {unknown} projectionCopy */
function compare(kin, webCopy, projectionCopy) {
  /** @type {Issue[]} */ const issues = [];
  const web = rec(webCopy), projection = rec(projectionCopy);
  const source = inspect(webCopy, 'web', issues), target = inspect(projectionCopy, 'projection', issues);
  const readingOrder = compareOrder(source.blocks, target.blocks, issues);
  compareBindings(web.bindings, projection.bindings, issues);
  const ids = union(source.blocks, target.blocks);
  for (let i = 0; i < ids.length; i += 1) {
    compareBindings(rec(lookup(source.blocks, ids[i])).bindings, rec(lookup(target.blocks, ids[i])).bindings,
      issues, ids[i]);
  }

  const aspect = { web: source.aspect, projection: target.aspect, preserved: false };
  if (aspect.web !== null && aspect.projection !== null) {
    aspect.preserved = max(aspect.web, aspect.projection) / min(aspect.web, aspect.projection) <= 1.25;
  }
  const webFocus = source.aspect === null ? [] : focus(source.blocks, web);
  const targetFocus = target.aspect === null ? [] : focus(target.blocks, projection);
  /** @type {Index<number>} */ const weights = newIndex();
  for (let i = 0; i < targetFocus.length; i += 1) store(weights, targetFocus[i].id, targetFocus[i].weight);
  // Near ties on Web leave room for different emphasis on the target.
  let hierarchy = true;
  for (let i = 0; i < webFocus.length; i += 1) for (let j = i + 1; j < webFocus.length; j += 1) {
    const high = webFocus[i], lower = webFocus[j];
    if (!(high.weight - lower.weight < 0.05 || lookup(weights, high.id) > lookup(weights, lower.id))) hierarchy = false;
  }
  const focalHierarchy = { web: webFocus, projection: targetFocus, preserved: readingOrder.preserved && hierarchy };

  const webRhythm = source.aspect === null ? [] : rhythm(source.blocks, web);
  const targetRhythm = target.aspect === null ? [] : rhythm(target.blocks, projection);
  let pacing = true;
  for (let i = 0; i < webRhythm.length; i += 1) {
    const gap = webRhythm[i].gap, next = i < targetRhythm.length ? targetRhythm[i].gap : undefined;
    if (!(gap != null && next != null && abs(gap - next) <= max(0.02, gap / 2))) pacing = false;
  }
  const whitespaceRhythm = { web: webRhythm, projection: targetRhythm,
    preserved: readingOrder.preserved && pacing };
  const flourishes = compareFlourishes(web, projection, target.blocks, issues);
  let refine = !aspect.preserved || !focalHierarchy.preserved || !whitespaceRhythm.preserved;
  for (let i = 0; i < flourishes.length; i += 1) {
    if (flourishes[i].decision === 'omit-cleanly' && flourishes[i].reason !== 'removed') refine = true;
  }
  /** @type {Decision} */
  const decision = issues.length ? 'rollback-to-stage-1' : refine ? 'refine-stage-2' : 'use-stage-2';
  return { kin, decision, aspect, focalHierarchy, whitespaceRhythm, readingOrder, flourishes, issues };
}

/**
 * Compare JSON captures for Email sheet, wide TUI and compact flow. unitAspect is unit width / height.
 * Blocks follow authored order. Bindings carry attachment and value. Emphasis uses [0,1] or box area share.
 * False legible flags carry other measured failures. Field-free background flourishes may overlap content.
 * Each argument is read once as own data; a read past its step or depth cap throws a TasteReadError naming it.
 * @param {Record<Kin, Snapshot>} web @param {Record<Kin, Snapshot>} projections
 */
export function evaluateTasteComparison(web, projections) {
  /** @type {ReturnType<typeof compare>[]} */ const comparisons = [];
  readCall((reads) => {
    for (let i = 0; i < KIN.length; i += 1) {
      const kin = KIN[i];
      reads.at = 'web';
      const w = field(reads, web, kin);
      reads.at = `web.${kin}`;
      const webCopy = copyOf(reads, w);
      reads.at = 'projections';
      const p = field(reads, projections, kin);
      reads.at = `projections.${kin}`;
      append(comparisons, compare(kin, webCopy, copyOf(reads, p)));
    }
  });
  let rollback = false, refine = false;
  for (let i = 0; i < comparisons.length; i += 1) {
    if (comparisons[i].decision === 'rollback-to-stage-1') rollback = true;
    if (comparisons[i].decision === 'refine-stage-2') refine = true;
  }
  /** @type {Decision} */
  const decision = rollback ? 'rollback-to-stage-1' : refine ? 'refine-stage-2' : 'use-stage-2';
  return { decision, comparisons };
}
