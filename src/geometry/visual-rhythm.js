// A capture is read once per call as own data (visual-rhythm-read.js) and measured with built-ins taken at load, so
// no getter, prototype, trap or later replaced built-in changes a measure.
import { SavedRangeError, SavedTypeError, abs, mapGetValue, mapHasValue, mapSetValue, max, min, newMap, newSet, push,
  readList, readSnapshot, reader, setAddValue, setHasValue, sorted, unit, visibleBoxes } from './visual-rhythm-read.js';

/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */
/** @typedef {{ id: string, box: Readonly<Rect>, emphasis?: number }} Block */
/** @typedef {{ width: number, height: number, fold?: number, blocks: readonly Readonly<Block>[] }} Snapshot */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {Snapshot & { surface: Surface }} Tier1Snapshot */
/** @typedef {{ id: string, left: number, right: number, top: number, bottom: number, mass: number }} VisibleBox */
/** @typedef {{ id: string, surface: Surface, width: number, rows?: number,
 *   kin: 'wide' | 'sheet' | 'compact' }} Preset */

// Each preset owns every field, rows too, so a prototype never supplies one.
/** @type {readonly Preset[]} */
const PRESETS = [
  { id: 'web:1280', surface: 'web', width: 1280, rows: undefined, kin: 'wide' },
  { id: 'web:768', surface: 'web', width: 768, rows: undefined, kin: 'sheet' },
  { id: 'web:375', surface: 'web', width: 375, rows: undefined, kin: 'compact' },
  { id: 'email:600', surface: 'email', width: 600, rows: undefined, kin: 'sheet' },
  { id: 'email:375', surface: 'email', width: 375, rows: undefined, kin: 'compact' },
  { id: 'tui:80x24', surface: 'tui', width: 80, rows: 24, kin: 'compact' },
  { id: 'tui:100x32', surface: 'tui', width: 100, rows: 32, kin: 'sheet' },
  { id: 'tui:160x48', surface: 'tui', width: 160, rows: 48, kin: 'wide' },
];

/** @param {readonly number[]} values */
function mean(values) {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

/** Integrate the union of the horizontal spans in each strip between successive box edges.
 * @param {VisibleBox[]} boxes
 */
function occupiedDensity(boxes) {
  const seen = newSet();
  /** @type {number[]} */
  const ends = [];
  const add = (/** @type {number} */ edge) => setHasValue(seen, edge) || (setAddValue(seen, edge), push(ends, edge));
  for (let i = 0; i < boxes.length; i++) add(boxes[i].top), add(boxes[i].bottom);
  const edges = sorted(ends, (a, b) => a - b), byLeft = sorted(boxes, (a, b) => a.left - b.left);
  let area = 0;
  for (let i = 1; i < edges.length; i++) {
    const top = edges[i - 1], bottom = edges[i];
    let end = 0, span = 0;
    for (let j = 0; j < byLeft.length; j++) {
      const box = byLeft[j];
      if (box.top >= bottom || box.bottom <= top) continue;
      span += max(0, box.right - max(end, box.left));
      end = max(end, box.right);
    }
    area += span * (bottom - top);
  }
  return unit(area);
}

/** Vertical overlaps, including chains, form a band. Touching bands have a zero gap.
 * @param {VisibleBox[]} boxes
 */
function verticalCadence(boxes) {
  const byTop = sorted(boxes, (a, b) => a.top - b.top);
  /** @type {number[]} */
  const gaps = [];
  let end = byTop[0].bottom;
  for (let i = 1; i < byTop.length; i++) {
    const top = byTop[i].top, bottom = byTop[i].bottom;
    if (top >= end) push(gaps, top - end);
    end = max(end, bottom);
  }
  let largest = 0;
  for (let i = 0; i < gaps.length; i++) largest = max(largest, gaps[i]);
  let smallest = largest;
  for (let i = 0; i < gaps.length; i++) smallest = min(smallest, gaps[i]);
  const consistency = gaps.length < 2 ? null : largest === 0 ? 1 : smallest / largest;
  return { gaps, meanGap: gaps.length ? mean(gaps) : null, consistency };
}

/**
 * Measure one capture in pixels or terminal cells. Its origin is (0, 0), height spans the measured layout,
 * and fold is the first viewport's bottom edge (defaults to height). Boxes are clipped to the capture.
 * Occupancy counts overlapping footprints once. Mass adds the visible area share of each block, or its
 * explicit emphasis in [0, 1] scaled by the visible fraction. Balance splits mass at mid-width and the fold.
 * Cadence gaps are fractions of layout height. Consistency is the smallest divided by the largest gap
 * (one when all gaps are zero, null when fewer than two gaps exist). Focal dominance is the leading share
 * of total mass, with ties settled by block id. A capture needs positive visible mass.
 * @param {Snapshot} snapshot
 */
export function measureVisualRhythm(snapshot) {
  return measure(readSnapshot(reader(), snapshot, 'snapshot'));
}

/** @param {Snapshot | null} snapshot */
function measure(snapshot) {
  if (!snapshot) throw new SavedTypeError('expected a layout snapshot');
  const fold = snapshot.fold === undefined ? snapshot.height : snapshot.fold;
  const boxes = visibleBoxes(snapshot, fold);
  let total = 0;
  for (let i = 0; i < boxes.length; i++) total += boxes[i].mass;
  if (total === 0) throw new SavedRangeError('snapshot needs positive visible mass');

  const centerOfMass = { x: 0, y: 0 };
  let left = 0, aboveFold = 0;
  const foldAt = fold / snapshot.height;
  /** @type {{ id: string, share: number }[]} */
  const shares = [];
  let lead = null;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i], share = box.mass / total;
    centerOfMass.x += ((box.left + box.right) / 2) * share;
    centerOfMass.y += ((box.top + box.bottom) / 2) * share;
    left += unit((0.5 - box.left) / (box.right - box.left)) * share;
    aboveFold += unit((foldAt - box.top) / (box.bottom - box.top)) * share;
    const entry = { id: box.id, share };
    push(shares, entry);
    if (lead === null || share > lead.share) lead = entry;
  }
  const density = occupiedDensity(boxes);
  return {
    occupiedDensity: density,
    breathingRoomRatio: 1 - density,
    verticalCadence: verticalCadence(boxes),
    balance: {
      centerOfMass: { x: unit(centerOfMass.x), y: unit(centerOfMass.y) },
      left: unit(left), right: unit(1 - left), aboveFold: unit(aboveFold), belowFold: unit(1 - aboveFold),
    },
    focal: { id: lead.id, dominanceRatio: lead.share, shares },
  };
}

/** @typedef {ReturnType<typeof measure>} Metrics */

/** @param {Metrics['verticalCadence']} a @param {Metrics['verticalCadence']} b */
function cadenceScore(a, b) {
  const count = max(a.gaps.length, b.gaps.length);
  const paired = min(a.gaps.length, b.gaps.length);
  let similarity = 0;
  for (let i = 0; i < paired; i++) similarity += 1 - abs(a.gaps[i] - b.gaps[i]);
  const profile = count ? similarity / count : 1;
  return a.consistency === null || b.consistency === null ? profile
    : mean([profile, 1 - abs(a.consistency - b.consistency)]);
}

/** @param {Metrics['focal']} a @param {Metrics['focal']} b */
function focalScore(a, b) {
  const left = newMap(), right = newMap(), seen = newSet();
  /** @type {string[]} */
  const ids = [];
  /** @param {Map<unknown, unknown>} map @param {Metrics['focal']['shares']} shares */
  const note = (map, shares) => {
    for (let i = 0; i < shares.length; i++) {
      const id = shares[i].id, share = shares[i].share;
      mapSetValue(map, id, share);
      if (!setHasValue(seen, id)) setAddValue(seen, id), push(ids, id);
    }
  };
  note(left, a.shares), note(right, b.shares);
  const order = sorted(ids, (x, y) => x < y ? -1 : x > y ? 1 : 0);
  const at = (/** @type {Map<unknown, unknown>} */ map, /** @type {string} */ id) => /** @type {number} */ (
    mapGetValue(map, id) ?? 0);
  let distance = 0;
  for (let i = 0; i < order.length; i++) distance += abs(at(left, order[i]) - at(right, order[i]));
  return 1 - mean([unit(distance / 2), abs(a.dominanceRatio - b.dominanceRatio)]);
}

/** @param {Metrics} a @param {Metrics} b */
function kinship(a, b) {
  const whitespace = 1 - abs(a.breathingRoomRatio - b.breathingRoomRatio);
  const cadence = cadenceScore(a.verticalCadence, b.verticalCadence);
  const balance = 1 - mean([
    abs(a.balance.centerOfMass.x - b.balance.centerOfMass.x),
    abs(a.balance.centerOfMass.y - b.balance.centerOfMass.y),
    abs(a.balance.left - b.balance.left),
    abs(a.balance.aboveFold - b.balance.aboveFold),
  ]);
  const focal = focalScore(a.focal, b.focal);
  return { score: mean([whitespace, cadence, balance, focal]), whitespace, cadence, balance, focal };
}

/**
 * Score two captures in [0, 1] with equal weight for breathing room, cadence, balance and focal hierarchy.
 * Cadence compares gaps in sequence and scores an unmatched gap as zero similarity. When both consistency
 * values exist, consistency similarity and sequence similarity have equal weight. Focal hierarchy compares
 * dominance and the distribution of mass by stable block id. A higher score means closer measured geometry.
 * @param {Snapshot} a @param {Snapshot} b
 */
export function compareVisualKinship(a, b) {
  const read = reader();
  const first = measure(readSnapshot(read, a, 'snapshot'));
  return kinship(first, measure(readSnapshot(read, b, 'snapshot')));
}

/** @param {import('./visual-rhythm-read.js').Read} read @param {unknown} list @param {string} stage */
function measureTier1(read, list, stage) {
  const snapshots = readList(read, list, stage, PRESETS.length);
  if (snapshots === null || snapshots.length !== PRESETS.length)
    throw new SavedTypeError(`${stage} needs one capture for each of the eight Tier-1 presets`);
  const metrics = newMap();
  for (let i = 0; i < snapshots.length; i++) {
    const snapshot = readSnapshot(read, snapshots[i], `${stage}[${i}]`, true);
    let preset = null;
    for (let j = 0; j < PRESETS.length && !preset; j++) {
      const at = PRESETS[j], rows = at.rows;
      if (snapshot?.surface === at.surface && snapshot.width === at.width
        && (rows === undefined || rows === (snapshot.fold ?? snapshot.height))) preset = at;
    }
    if (!preset) throw new SavedRangeError(`${stage} contains an unsupported Tier-1 preset`);
    if (mapHasValue(metrics, preset.id)) throw new SavedRangeError(`${stage} contains duplicate preset ${preset.id}`);
    mapSetValue(metrics, preset.id, measure(snapshot));
  }
  return metrics;
}

/** @param {Map<unknown, unknown>} metrics @param {string} id @returns {Metrics} */
const metricOf = (metrics, id) => /** @type {Metrics} */ (mapGetValue(metrics, id));

/** @param {Map<unknown, unknown>} metrics */
function stageKinship(metrics) {
  const pairs = [], scores = [];
  for (let i = 0; i < PRESETS.length; i++) {
    for (let j = i + 1; j < PRESETS.length; j++) {
      const a = PRESETS[i], b = PRESETS[j];
      if (a.kin !== b.kin || a.surface === b.surface) continue;
      const pair = { kin: a.kin, from: a.id, to: b.id, ...kinship(metricOf(metrics, a.id), metricOf(metrics, b.id)) };
      push(pairs, pair), push(scores, pair.score);
    }
  }
  return { score: mean(scores), pairs };
}

/**
 * Compare complete Stage 1 and Stage 2 sets in preset order. For TUI, fold (or height if omitted) is the
 * viewport row count, so the measured layout can continue below it. Each stage's score is the mean over
 * cross-surface pairs within each layout family: wide (1280 and 160x48), sheet (768, 600 and 100x32),
 * compact (both 375 widths and 80x24). Delta is Stage 2 minus Stage 1 kinship.
 * @param {readonly Tier1Snapshot[]} stage1 @param {readonly Tier1Snapshot[]} stage2
 */
export function compareVisualRhythm(stage1, stage2) {
  const read = reader();
  const before = measureTier1(read, stage1, 'Stage 1');
  const after = measureTier1(read, stage2, 'Stage 2');
  const comparisons = [];
  for (let i = 0; i < PRESETS.length; i++) {
    const at = PRESETS[i], id = at.id, rows = at.rows;
    push(comparisons, { id, surface: at.surface, width: at.width, ...(rows !== undefined && { rows }),
      stage1: metricOf(before, id), stage2: metricOf(after, id) });
  }
  const baseline = stageKinship(before), candidate = stageKinship(after);
  return { comparisons, kinship: { stage1: baseline, stage2: candidate, delta: candidate.score - baseline.score } };
}
