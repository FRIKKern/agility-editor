const SURFACES = /** @type {const} */ (['web', 'mail', 'tui']);
// Normalized whitespace and content density targets by surface.
const TARGETS = { web: [0.3, 0.55], mail: [0.28, 0.6], tui: [0.18, 0.72] };
const FIELD_SEGMENT = /^(?!__proto__$|constructor$|prototype$)[a-zA-Z_][a-zA-Z0-9_-]*$/;

/** @typedef {(typeof SURFACES)[number]} Surface */
/** @typedef {Surface | 'email'} SurfaceToken */
/** @typedef {{ field: string, mode?: string, fallback?: string, value?: unknown }} Binding */
/** @typedef {{ id: string, kind: string, level?: number, bindings?: readonly Binding[] }} Block */
/** @typedef {{ breathingRoom: number, density: number }} Visual */
/** @typedef {{ blocks: readonly Block[], readingOrder?: readonly string[], bindings?: readonly Binding[],
 *   visual: Visual }} Snapshot */
/** @typedef {{ stage: 1 | 2, checkpointId: string, surfaces: Partial<Record<SurfaceToken, Snapshot>> }} Stage */
/** @typedef {{ code: string, stage?: 1 | 2, blockId?: string, field?: string }} Finding */
/** @typedef {Finding & { surface?: Surface }} Blocker */
/** @typedef {(code: string, detail?: Omit<Finding, 'code'>) => void} Report */
/** @typedef {'promote' | 'hold-at-checkpoint'} Verdict */

const named = (value) => typeof value === 'string' && !!value.trim();
const unit = (value) => Number.isFinite(value) && value >= 0 && value <= 1;
const record = (value) => value !== null && typeof value === 'object' &&
  [null, Object.prototype].includes(Object.getPrototypeOf(value));
const percent = (matched, total) => total ? Math.round(100 * matched / total) : 100;
/** @param {Blocker[]} reasons @returns {Verdict} */
const verdict = (reasons) => reasons.length ? 'hold-at-checkpoint' : 'promote';

function isJsonData(value, ancestors = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value)) return true;
  if ((!record(value) && !Array.isArray(value)) || ancestors.has(value)) return false;
  ancestors.add(value);
  const children = Array.isArray(value) ? [...value] : Object.values(value);
  const valid = children.every((child) => isJsonData(child, ancestors));
  ancestors.delete(value);
  return valid;
}

// JSON object key order is immaterial. Arrays and scalars compare exactly.
function sameData(left, right) {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, i) => sameData(value, right[i]));
  }
  if (!record(left) || !record(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameData(left[key], right[key]));
}

/** @param {readonly Binding[]} rows @param {Report} report @param {string} [blockId] */
function bindings(rows, report, blockId) {
  /** @type {Map<string, Binding>} */
  const fields = new Map();
  const owner = blockId === undefined ? {} : { blockId };
  if (rows === undefined) return fields;
  if (!Array.isArray(rows)) report('invalid-bindings', owner);
  else for (const row of rows) {
    const field = row?.field;
    if (!record(row) || typeof field !== 'string' || !field.split('.').every((part) => FIELD_SEGMENT.test(part)) ||
        (row.mode !== undefined && !named(row.mode)) ||
        (row.fallback !== undefined && typeof row.fallback !== 'string') || !isJsonData(row)) {
      report('invalid-binding', owner);
    } else if (fields.has(field)) report('duplicate-binding', { ...owner, field });
    else fields.set(field, row);
  }
  return fields;
}

/** @param {Snapshot | undefined} snapshot @param {Report} report */
function inspect(snapshot, report) {
  if (!record(snapshot) || !Array.isArray(snapshot.blocks) || !snapshot.blocks.length) {
    report('missing-snapshot');
    return null;
  }
  /** @type {Map<string, { kind: string, level?: number, bindings: Map<string, Binding> }>} */
  const blocks = new Map();
  for (const block of snapshot.blocks) {
    if (!record(block) || !named(block.id) || !named(block.kind) || blocks.has(block.id)) {
      report('invalid-block');
      continue;
    }
    const { id: blockId, kind, level } = block;
    if (kind === 'heading' && (!Number.isInteger(level) || level < 1 || level > 6)) {
      report('invalid-heading-level', { blockId });
    }
    blocks.set(blockId, { kind, level, bindings: bindings(block.bindings, report, blockId) });
  }
  const order = snapshot.readingOrder === undefined ? [...blocks.keys()] : snapshot.readingOrder;
  if (!blocks.size || !Array.isArray(order) || order.length !== blocks.size ||
      new Set(order).size !== blocks.size || [...order].some((id) => !blocks.has(id))) {
    report('invalid-reading-order');
    return null;
  }
  const visual = snapshot.visual;
  if (!record(visual) || !unit(visual.breathingRoom) || !unit(visual.density)) report('invalid-visual-evidence');
  return { blocks, order, visual, bindings: bindings(snapshot.bindings, report) };
}

/** @param {Surface} surface @param {Stage} stage @param {Report} report */
function snapshotFor(surface, stage, report) {
  const surfaces = stage?.surfaces;
  if (!record(surfaces)) return inspect(undefined, report);
  if (surface === 'mail' && Object.hasOwn(surfaces, 'email')) {
    if (Object.hasOwn(surfaces, 'mail')) {
      report('ambiguous-mail-snapshot');
      return null;
    }
    return inspect(surfaces.email, report);
  }
  return inspect(Object.hasOwn(surfaces, surface) ? surfaces[surface] : undefined, report);
}

/** @param {Stage} checkpoint @param {Stage} candidate @param {Report} report */
function checkLineage(checkpoint, candidate, report) {
  if (checkpoint?.stage !== 1) report('invalid-stage', { stage: 1 });
  if (candidate?.stage !== 2) report('invalid-stage', { stage: 2 });
  if (!named(checkpoint?.checkpointId) || !named(candidate?.checkpointId)) report('checkpoint-lineage-missing');
  else if (checkpoint.checkpointId !== candidate.checkpointId) report('checkpoint-lineage-mismatch');
}

/** @param {Map<string, Binding>} before @param {Map<string, Binding>} after
 * @param {Report} report @param {string} [blockId]
 */
function compareBindings(before = new Map(), after = new Map(), report, blockId) {
  const fields = new Set([...before.keys(), ...after.keys()]);
  let matched = 0;
  for (const field of [...fields].sort()) {
    if (sameData(before.get(field), after.get(field))) matched++;
    else {
      const code = !after.has(field) ? 'missing-binding' : !before.has(field) ? 'added-binding' : 'changed-binding';
      report(code, blockId === undefined ? { field } : { blockId, field });
    }
  }
  return { matched, total: fields.size };
}

/** @param {ReturnType<typeof inspect>} before @param {ReturnType<typeof inspect>} after @param {Report} report */
function compareContent(before, after, report) {
  if (!before || !after) return { hierarchy: null, bindingFidelity: null, readingOrder: null };
  const ids = new Set([...before.order, ...after.order]);
  const beforeShared = before.order.filter((id) => after.blocks.has(id));
  const afterShared = after.order.filter((id) => before.blocks.has(id));
  let ordered = 0;
  for (const [i, blockId] of beforeShared.entries()) {
    if (blockId === afterShared[i]) ordered++;
    else report('reading-order-inverted', { blockId });
  }
  let hierarchy = 0;
  const totals = compareBindings(before.bindings, after.bindings, report);
  for (const blockId of ids) {
    const left = before.blocks.get(blockId);
    const right = after.blocks.get(blockId);
    if (!left || !right) report(left ? 'missing-block' : 'added-block', { blockId });
    else if (left.kind === right.kind && (left.kind !== 'heading' || left.level === right.level)) hierarchy++;
    else report('changed-hierarchy', { blockId });
    const { matched, total } = compareBindings(left?.bindings, right?.bindings, report, blockId);
    totals.matched += matched;
    totals.total += total;
  }
  return { hierarchy: percent(hierarchy, ids.size), bindingFidelity: percent(totals.matched, totals.total),
    readingOrder: percent(ordered, ids.size) };
}

/** @param {Surface} surface @param {Visual} [visual] */
function scoreVisual(surface, visual) {
  const [room, density] = TARGETS[surface];
  const grade = (observed, target) => unit(observed)
    ? Math.round(100 * (1 - Math.abs(observed - target) / Math.max(target, 1 - target)))
    : null;
  return { breathingRoom: grade(visual?.breathingRoom, room), densityBalance: grade(visual?.density, density) };
}

/** @param {ReturnType<typeof scoreVisual>} scores */
function visualTotal({ breathingRoom, densityBalance }) {
  return breathingRoom === null || densityBalance === null ? null : (breathingRoom + densityBalance) / 2;
}

/**
 * Grade one Tier-1 surface from JSON evidence for the same immutable checkpointId.
 * List canonical blocks in reading order or supply every ID once in readingOrder.
 * Protect all bindings, including document-level bindings and resolved JSON values.
 * Supply viewport-normalized visual measurements in [0, 1]. Scores are percentages or null.
 * Each stage accepts one mail alias. Results use "mail".
 * @param {Stage} checkpoint @param {Stage} candidate @param {SurfaceToken} surface
 */
export function scoreTasteCandidate(checkpoint, candidate, surface) {
  const name = surface === 'email' ? 'mail' : surface;
  /** @type {Blocker[]} */
  const blockingReasons = [];
  /** @type {Report} */
  const report = (code, detail) => {
    blockingReasons.push({ code, surface: name, ...detail });
  };
  if (!SURFACES.includes(name)) {
    return { surface: null, scores: null, checkpointVisual: null, visualDelta: null, rollbackSafe: false,
      blockingReasons: [{ code: 'unsupported-surface' }], verdict: /** @type {Verdict} */ ('hold-at-checkpoint') };
  }
  checkLineage(checkpoint, candidate, report);
  const before = snapshotFor(name, checkpoint, (code, detail) => report(code, { stage: 1, ...detail }));
  const after = snapshotFor(name, candidate, (code, detail) => report(code, { stage: 2, ...detail }));
  const content = compareContent(before, after, report);
  const checkpointVisual = scoreVisual(name, before?.visual);
  const visual = scoreVisual(name, after?.visual);
  const baseline = visualTotal(checkpointVisual);
  const refined = visualTotal(visual);
  const visualDelta = baseline === null || refined === null ? null : refined - baseline;
  const rollbackSafe = blockingReasons.length === 0;
  if (visualDelta !== null && visualDelta < 0) report('visual-regression');
  return { surface: name, scores: { ...content, ...visual }, checkpointVisual, visualDelta,
    rollbackSafe, blockingReasons, verdict: verdict(blockingReasons) };
}

/**
 * Promote when all three surfaces clear their gates and at least one improves on its checkpoint visually.
 * A single-surface verdict indicates whether that surface cleared its gates.
 * @param {Stage} checkpoint @param {Stage} candidate
 */
export function compareStageCandidates(checkpoint, candidate) {
  const web = scoreTasteCandidate(checkpoint, candidate, 'web');
  const mail = scoreTasteCandidate(checkpoint, candidate, 'mail');
  const tui = scoreTasteCandidate(checkpoint, candidate, 'tui');
  const cards = [web, mail, tui];
  const blockingReasons = cards.flatMap((card) => card.blockingReasons);
  if (!blockingReasons.length && !cards.some((card) => card.visualDelta > 0)) {
    blockingReasons.push({ code: 'no-visual-improvement' });
  }
  return { surfaces: { web, mail, tui }, rollbackSafe: cards.every((card) => card.rollbackSafe),
    blockingReasons, verdict: verdict(blockingReasons) };
}

/** @param {Stage} checkpoint @param {Stage} candidate */
export function isSafePromotion(checkpoint, candidate) {
  return compareStageCandidates(checkpoint, candidate).verdict === 'promote';
}
