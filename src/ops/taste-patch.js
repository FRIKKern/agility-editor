import { copyData, isDataRecord } from '../model/intent.js';
import { OpRefused } from './place.js';

/** @typedef {'web' | 'email' | 'tui'} TasteSurface */
/** @typedef {{ blockId: string, sectionId?: string }} BlockTarget */
/** @typedef {{ fit?: 'contain' | 'cover', focal?: readonly [number, number] }} MediaFraming */
/** @typedef {{
 *   spacingRhythm?: 'compact' | 'regular' | 'open', focalEmphasis?: number, columnBalance?: number,
 *   mediaFraming?: MediaFraming, halfBlockHint?: boolean
 * }} VisualHints */
/** @typedef {BlockTarget & VisualHints} Refinement */
/** @typedef {BlockTarget & { kind: keyof VisualHints, before: null, after: VisualHints[keyof VisualHints] }} Diff */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {{ block: Block, sectionId?: string, order: number }} IndexedBlock */
/** @template T @typedef {{ stage: 2, surface: TasteSurface, checkpoint: T, refinements: Refinement[] }} Preview */
/** @template T @typedef {{
 *   apply: (current?: T) => Preview<T>, inverse: (preview: Preview<T>) => T,
 *   diffSummary: { surface: TasteSurface, changes: Diff[] }, stage: 2
 * }} TastePlan */

const SURFACES = new Set(['web', 'email', 'tui']);
const MEDIA = new Set(['figure', 'image', 'media', 'video', 'audio', 'embed']);
/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && Boolean(value.trim());
const unit = (value) => typeof value === 'number' && value >= 0 && value <= 1;

/** @param {unknown} value */
function validFraming(value) {
  if (!isDataRecord(value)) return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((key) => key === 'fit'
    ? value.fit === 'contain' || value.fit === 'cover'
    : key === 'focal' && Array.isArray(value.focal) && value.focal.length === 2 && value.focal.every(unit));
}

const HINTS = {
  spacingRhythm: (value) => ['compact', 'regular', 'open'].includes(value),
  focalEmphasis: unit,
  columnBalance: (value) => unit(value) && value > 0,
  mediaFraming: validFraming,
  halfBlockHint: (value) => typeof value === 'boolean',
};

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw new OpRefused(code, message, [{ code, path, message }]);
}

/** @param {unknown} value @returns {any} */
const bare = (value) => value === null || typeof value !== 'object' ? value : Array.isArray(value) ? value.map(bare)
  : Object.assign(Object.create(null), Object.fromEntries(Object.entries(value).map(([key, at]) => [key, bare(at)])));

/** A JSON copy whose records have no prototype, so no read of it reaches Object.prototype. What a trap makes
 * unreadable is refused: copyData throws only the refusal or a fresh TypeError, never what the trap threw.
 * @param {unknown} value @param {string} code @param {string} path */
function snapshot(value, code, path) {
  try {
    return bare(copyData(value, path, (at, message) => refuse(code, at, message)));
  } catch (error) {
    if (error instanceof OpRefused) throw error;
    return refuse(code, path, 'expected readable JSON data');
  }
}

/** Compare with a validated snapshot by value, without evaluating candidate properties. A value a proxy trap makes
 * unreadable does not match. @param {unknown} value @param {unknown} expected @returns {boolean}
 */
function matchesSnapshot(value, expected) {
  try {
    return matches(value, expected);
  } catch {
    return false;
  }
}

/** @param {unknown} value @param {unknown} expected @returns {boolean} */
function matches(value, expected) {
  if (Object.is(value, expected)) return true;
  if (expected === null || typeof expected !== 'object') return false;
  if (Array.isArray(expected)) {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
  } else if (!isDataRecord(value)) return false;
  const keys = Reflect.ownKeys(/** @type {object} */ (value));
  return keys.length === Reflect.ownKeys(expected).length && keys.every((key) => {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    const original = Object.getOwnPropertyDescriptor(expected, key);
    return slot && original && slot.enumerable === original.enumerable && Object.hasOwn(slot, 'value') &&
      matches(slot.value, original.value);
  });
}

/** @param {unknown} checkpoint */
function blockIndex(checkpoint) {
  /** @type {Map<string, IndexedBlock[]>} */
  const index = new Map();
  let order = 0;

  /** @param {unknown} blocks @param {string} path @param {string} [sectionId] */
  function visit(blocks, path, sectionId) {
    if (!Array.isArray(blocks)) refuse('checkpoint', path, 'expected an authored block list');
    for (const [position, block] of blocks.entries()) {
      const at = `${path}.${position}`;
      if (!isDataRecord(block) || !named(block.id) || !named(block.type))
        refuse('checkpoint', at, 'each authored block needs an id and type');
      const { id } = block;
      if (!index.has(id)) index.set(id, []);
      index.get(id).push({ block: /** @type {Block} */ (block), sectionId, order: order++ });
      if (Object.hasOwn(block, 'blocks')) visit(block.blocks, `${at}.blocks`, sectionId);
    }
  }

  if (!isDataRecord(checkpoint)) refuse('checkpoint', 'checkpoint', 'expected a Stage 1 document');
  if (Object.hasOwn(checkpoint, 'sections')) {
    if (!Array.isArray(checkpoint.sections)) refuse('checkpoint', 'checkpoint.sections', 'expected a section list');
    const sections = new Set();
    for (const [position, section] of checkpoint.sections.entries()) {
      const at = `checkpoint.sections.${position}`;
      if (!isDataRecord(section) || !named(section.id) || sections.has(section.id))
        refuse('checkpoint', at, 'each section needs a unique id');
      sections.add(section.id);
      visit(section.blocks, `${at}.blocks`, section.id);
    }
  } else {
    const sectionId = checkpoint.type === 'section' && named(checkpoint.id) ? checkpoint.id : undefined;
    if (checkpoint.type === 'section' && sectionId === undefined)
      refuse('checkpoint', 'checkpoint.id', 'a section needs an id');
    visit(checkpoint.blocks, 'checkpoint.blocks', sectionId);
  }
  if (!index.size) refuse('checkpoint', 'checkpoint', 'expected at least one authored block');
  return index;
}

/** @param {unknown} candidate @param {TasteSurface} surface @param {ReturnType<typeof blockIndex>} index */
function reviewRows(candidate, surface, index) {
  const list = snapshot(candidate, 'refinement', 'refinements');
  if (!Array.isArray(list) || !list.length) refuse('refinement', 'refinements', 'expected a nonempty list of hints');
  const seen = new Set();
  const rows = list.map((row, position) => {
    const path = `refinements.${position}`;
    if (!isDataRecord(row)) refuse('refinement', path, 'expected a refinement record');
    const { blockId, sectionId, ...hints } = row;
    if (!named(blockId) || (sectionId !== undefined && !named(sectionId)))
      refuse('target', path, 'expected a block id and an optional section id');
    const matches = index.get(blockId) ?? [];
    const targets = sectionId === undefined ? matches : matches.filter((target) => target.sectionId === sectionId);
    if (targets.length !== 1 || seen.has(targets[0]))
      refuse('target', path, 'each refinement needs a distinct, unambiguous authored block');
    const [target] = targets;
    seen.add(target);

    const fields = Object.entries(hints);
    if (!fields.length) refuse('refinement', path, 'expected at least one visual hint');
    const address = { blockId, ...(target.sectionId !== undefined && { sectionId: target.sectionId }) };
    const changes = fields.map(([kind, value]) => {
      const at = `${path}.${kind}`;
      if (!Object.hasOwn(HINTS, kind) || !HINTS[kind](value))
        refuse('refinement', at, 'expected an allowed visual hint and value');
      if (kind === 'halfBlockHint' && surface !== 'tui') refuse('surface', at, 'half-block hints are TUI only');
      if ((kind === 'mediaFraming' || kind === 'halfBlockHint') &&
        !MEDIA.has(target.block.type) && target.block.binding?.mode !== 'media')
        refuse('target', at, 'this hint requires a media block');
      return /** @type {Diff} */ ({ ...address, kind, before: null, after: value });
    });
    return { order: target.order, refinement: /** @type {Refinement} */ ({ ...address, ...hints }), changes };
  });
  return rows.sort((a, b) => a.order - b.order);
}

/**
 * Plan a visual overlay on a canonical JSON checkpoint with ordered `blocks` or draft `sections`.
 * Supply one refinement per block. `sectionId` resolves ids shared by different sections.
 * Emphasis is a weight in [0, 1]. Column balance is a preferred width share in (0, 1].
 * Media focal coordinates are normalized. The TUI half-block hint is a preference for the renderer.
 * `apply()` creates a detached preview. Pass the current checkpoint to fence against intervening edits.
 * `inverse(preview)` restores the checkpoint from a matching preview. Review diffs follow authored order.
 * @template T @param {T} checkpoint @param {TasteSurface} surface @param {readonly Refinement[]} candidate
 * @returns {TastePlan<T>}
 */
export function planTastePatch(checkpoint, surface, candidate) {
  if (!SURFACES.has(surface)) refuse('surface', 'surface', 'expected web, email or tui');
  // The checkpoint is screened, cloned before the refinements are read, and the clone is what is validated and kept.
  snapshot(checkpoint, 'checkpoint', 'checkpoint');
  let baseline;
  try {
    baseline = structuredClone(checkpoint);
  } catch {
    refuse('checkpoint', 'checkpoint', 'expected a checkpoint that can be cloned');
  }
  const rows = reviewRows(candidate, surface, blockIndex(snapshot(baseline, 'checkpoint', 'checkpoint')));
  /** @type {Preview<T>} */
  const preview = { stage: 2, surface, checkpoint: baseline, refinements: rows.map(({ refinement }) => refinement) };

  return {
    stage: 2,
    diffSummary: { surface, changes: structuredClone(rows.flatMap(({ changes }) => changes)) },
    apply(current = baseline) {
      if (!matchesSnapshot(current, baseline))
        refuse('stale', 'checkpoint', 'the Stage 1 checkpoint changed after planning');
      return structuredClone(preview);
    },
    inverse(current) {
      if (!matchesSnapshot(current, preview))
        refuse('stale', 'preview', 'rollback requires the matching Stage 2 preview');
      return structuredClone(baseline);
    },
  };
}
