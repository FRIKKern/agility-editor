/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */
/** @typedef {{ id: string, box: Readonly<Rect>, emphasis?: number }} Block */
/** @typedef {{ width: number, height: number, fold?: number, blocks: readonly Readonly<Block>[] }} Snapshot */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {Snapshot & { surface: Surface }} Tier1Snapshot */
/** @typedef {{ id: string, left: number, right: number, top: number, bottom: number, mass: number }} VisibleBox */
/** @typedef {{ id: string, surface: Surface, width: number, rows?: number,
 *   kin: 'wide' | 'sheet' | 'compact' }} Preset */

/** @type {readonly Preset[]} */
const PRESETS = [
  { id: 'web:1280', surface: 'web', width: 1280, kin: 'wide' },
  { id: 'web:768', surface: 'web', width: 768, kin: 'sheet' },
  { id: 'web:375', surface: 'web', width: 375, kin: 'compact' },
  { id: 'email:600', surface: 'email', width: 600, kin: 'sheet' },
  { id: 'email:375', surface: 'email', width: 375, kin: 'compact' },
  { id: 'tui:80x24', surface: 'tui', width: 80, rows: 24, kin: 'compact' },
  { id: 'tui:100x32', surface: 'tui', width: 100, rows: 32, kin: 'sheet' },
  { id: 'tui:160x48', surface: 'tui', width: 160, rows: 48, kin: 'wide' },
];

/** @param {number} value */
const unit = (value) => Math.max(0, Math.min(1, value));
/** @param {number} value */
const positive = (value) => Number.isFinite(value) && value > 0;
/** @param {readonly number[]} values */
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** @param {Snapshot} snapshot @param {number} fold @returns {VisibleBox[]} */
function visibleBoxes({ width, height, blocks }, fold) {
  if (!positive(width) || !positive(height) || !positive(fold) || fold > height)
    throw new RangeError('snapshot dimensions and fold must bound a positive finite extent');
  if (!Array.isArray(blocks) || !blocks.length) throw new TypeError('snapshot needs a nonempty block list');
  /** @type {Set<string>} */
  const ids = new Set();
  /** @type {VisibleBox[]} */
  const visible = [];
  for (const block of blocks) {
    const { id, box, emphasis } = block ?? {};
    if (typeof id !== 'string' || !id.trim() || ids.has(id))
      throw new TypeError('snapshot blocks need unique, nonempty ids');
    ids.add(id);
    if (!box || !Number.isFinite(box.x) || !Number.isFinite(box.y) || !positive(box.w) || !positive(box.h))
      throw new RangeError(`invalid box for block ${id}`);
    if (emphasis !== undefined && (!Number.isFinite(emphasis) || emphasis < 0 || emphasis > 1))
      throw new RangeError(`emphasis for block ${id} must be in [0, 1]`);

    const { x, y, w, h } = box;
    const x0 = Math.max(0, x), x1 = Math.min(width, x + w);
    const y0 = Math.max(0, y), y1 = Math.min(height, y + h);
    const left = x0 / width, right = x1 / width, top = y0 / height, bottom = y1 / height;
    if (left >= right || top >= bottom) continue;
    const mass = emphasis === undefined
      ? ((x1 - x0) / width) * ((y1 - y0) / height)
      : emphasis * unit((x1 - x0) / w) * unit((y1 - y0) / h);
    visible.push({ id, left, right, top, bottom, mass });
  }
  return visible.sort((a, b) => a.id < b.id ? -1 : Number(a.id > b.id));
}

/** Integrate the union of the horizontal spans in each strip between successive box edges.
 * @param {VisibleBox[]} boxes
 */
function occupiedDensity(boxes) {
  const edges = [...new Set(boxes.flatMap(({ top, bottom }) => [top, bottom]))].sort((a, b) => a - b);
  const byLeft = boxes.toSorted((a, b) => a.left - b.left);
  let area = 0;
  for (let i = 1; i < edges.length; i++) {
    const top = edges[i - 1], bottom = edges[i];
    let end = 0, span = 0;
    for (const box of byLeft) {
      if (box.top >= bottom || box.bottom <= top) continue;
      span += Math.max(0, box.right - Math.max(end, box.left));
      end = Math.max(end, box.right);
    }
    area += span * (bottom - top);
  }
  return unit(area);
}

/** Vertical overlaps, including chains, form a band. Touching bands have a zero gap.
 * @param {VisibleBox[]} boxes
 */
function verticalCadence(boxes) {
  const byTop = boxes.toSorted((a, b) => a.top - b.top);
  const gaps = [];
  let end = byTop[0].bottom;
  for (const { top, bottom } of byTop.slice(1)) {
    if (top >= end) gaps.push(top - end);
    end = Math.max(end, bottom);
  }
  const largest = gaps.reduce((max, gap) => Math.max(max, gap), 0);
  const smallest = gaps.reduce((min, gap) => Math.min(min, gap), largest);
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
  if (!snapshot) throw new TypeError('expected a layout snapshot');
  const fold = snapshot.fold === undefined ? snapshot.height : snapshot.fold;
  const boxes = visibleBoxes(snapshot, fold);
  const total = boxes.reduce((sum, box) => sum + box.mass, 0);
  if (total === 0) throw new RangeError('snapshot needs positive visible mass');

  const centerOfMass = { x: 0, y: 0 };
  let left = 0, aboveFold = 0;
  const foldAt = fold / snapshot.height;
  const shares = boxes.map((box) => {
    const share = box.mass / total;
    centerOfMass.x += ((box.left + box.right) / 2) * share;
    centerOfMass.y += ((box.top + box.bottom) / 2) * share;
    left += unit((0.5 - box.left) / (box.right - box.left)) * share;
    aboveFold += unit((foldAt - box.top) / (box.bottom - box.top)) * share;
    return { id: box.id, share };
  });
  const lead = shares.reduce((best, block) => block.share > best.share ? block : best);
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

/** @typedef {ReturnType<typeof measureVisualRhythm>} Metrics */

/** @param {Metrics['verticalCadence']} a @param {Metrics['verticalCadence']} b */
function cadenceScore(a, b) {
  const count = Math.max(a.gaps.length, b.gaps.length);
  const paired = Math.min(a.gaps.length, b.gaps.length);
  let similarity = 0;
  for (let i = 0; i < paired; i++) similarity += 1 - Math.abs(a.gaps[i] - b.gaps[i]);
  const profile = count ? similarity / count : 1;
  return a.consistency === null || b.consistency === null ? profile
    : mean([profile, 1 - Math.abs(a.consistency - b.consistency)]);
}

/** @param {Metrics['focal']} a @param {Metrics['focal']} b */
function focalScore(a, b) {
  const left = new Map(a.shares.map(({ id, share }) => [id, share]));
  const right = new Map(b.shares.map(({ id, share }) => [id, share]));
  let distance = 0;
  for (const id of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    distance += Math.abs((left.get(id) ?? 0) - (right.get(id) ?? 0));
  }
  return 1 - mean([unit(distance / 2), Math.abs(a.dominanceRatio - b.dominanceRatio)]);
}

/** @param {Metrics} a @param {Metrics} b */
function kinship(a, b) {
  const whitespace = 1 - Math.abs(a.breathingRoomRatio - b.breathingRoomRatio);
  const cadence = cadenceScore(a.verticalCadence, b.verticalCadence);
  const balance = 1 - mean([
    Math.abs(a.balance.centerOfMass.x - b.balance.centerOfMass.x),
    Math.abs(a.balance.centerOfMass.y - b.balance.centerOfMass.y),
    Math.abs(a.balance.left - b.balance.left),
    Math.abs(a.balance.aboveFold - b.balance.aboveFold),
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
  return kinship(measureVisualRhythm(a), measureVisualRhythm(b));
}

/** @param {readonly Tier1Snapshot[]} snapshots @param {string} stage */
function measureTier1(snapshots, stage) {
  if (!Array.isArray(snapshots) || snapshots.length !== PRESETS.length)
    throw new TypeError(`${stage} needs one capture for each of the eight Tier-1 presets`);
  /** @type {Map<string, Metrics>} */
  const metrics = new Map();
  for (const snapshot of snapshots) {
    const preset = PRESETS.find(({ surface, width, rows }) => snapshot?.surface === surface
      && snapshot.width === width && (rows === undefined || rows === (snapshot.fold ?? snapshot.height)));
    if (!preset) throw new RangeError(`${stage} contains an unsupported Tier-1 preset`);
    if (metrics.has(preset.id)) throw new RangeError(`${stage} contains duplicate preset ${preset.id}`);
    metrics.set(preset.id, measureVisualRhythm(snapshot));
  }
  return metrics;
}

/** @param {Map<string, Metrics>} metrics */
function stageKinship(metrics) {
  const pairs = PRESETS.flatMap((a, index) => PRESETS.slice(index + 1)
    .filter((b) => a.kin === b.kin && a.surface !== b.surface)
    .map((b) => ({ kin: a.kin, from: a.id, to: b.id, ...kinship(metrics.get(a.id), metrics.get(b.id)) })));
  return { score: mean(pairs.map(({ score }) => score)), pairs };
}

/**
 * Compare complete Stage 1 and Stage 2 sets in preset order. For TUI, fold (or height if omitted) is the
 * viewport row count, so the measured layout can continue below it. Each stage's score is the mean over
 * cross-surface pairs within each layout family: wide (1280 and 160x48), sheet (768, 600 and 100x32),
 * compact (both 375 widths and 80x24). Delta is Stage 2 minus Stage 1 kinship.
 * @param {readonly Tier1Snapshot[]} stage1 @param {readonly Tier1Snapshot[]} stage2
 */
export function compareVisualRhythm(stage1, stage2) {
  const before = measureTier1(stage1, 'Stage 1');
  const after = measureTier1(stage2, 'Stage 2');
  const comparisons = PRESETS.map(({ id, surface, width, rows }) => ({
    id, surface, width, ...(rows !== undefined && { rows }), stage1: before.get(id), stage2: after.get(id),
  }));
  const baseline = stageKinship(before), candidate = stageKinship(after);
  return { comparisons, kinship: { stage1: baseline, stage2: candidate, delta: candidate.score - baseline.score } };
}
