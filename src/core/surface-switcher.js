import { fieldPath, isRecord } from '../model/binding.js';
import { isList, ownData, ownItems, ownRecord } from '../model/own-data.js';
import { readingOrder } from '../model/place.js';
import { filterSelection } from '../ops/selection-ops.js';
import { planShellSwitch } from './shell-profile.js';

/** @typedef {import('./shell-profile.js').PreviewTarget} Surface */
/** @typedef {import('./shell-profile.js').ShellId} ShellId */
/** @typedef {import('../history/taste-journal.js').Journal} Journal */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {Surface | 'mail'} SurfaceInput */
/** @typedef {1 | 2} Stage */
/** @typedef {'missing-taste' | 'stale-revision' | 'wrong-surface' | 'rejected-taste'} FallbackReason */
/** @typedef {{ blockId?: string, field?: string }} InspectorIntent */
/** @typedef {{ surface: SurfaceInput, stage?: Stage, selected?: readonly string[],
 *   inspector?: InspectorIntent | null, scrollProgress?: number }} SurfaceState */
/** @typedef {{ surface?: SurfaceInput, stage?: Stage }} Destination */
/** @template T @typedef {{ sourceRev: string, checkpoint: T, taste?: Journal }} PreviewInputs */

/** @type {Readonly<Record<Surface, ShellId>>} */
const SHELLS = Object.freeze({ web: 'page-builder', email: 'email-composer', tui: 'tui-workspace' });

/** No filter, as own keys: an inherited `role` or `field` never narrows a selection. */
const ALL = Object.freeze(Object.create(null));

/** The length a list holds as its own data; 0 for no list, or when a trap throws. @param {unknown} list */
function ownLength(list) {
  try {
    const length = isList(list) ? Object.getOwnPropertyDescriptor(list, 'length')?.value : 0;
    return Number.isSafeInteger(length) ? length : 0;
  } catch {
    return 0;
  }
}

/** A list's own items in index order: holes, accessors and Array.prototype supply none. @param {unknown} list */
const values = (list) => ownItems(list).map(([, item]) => item);

/** A list's own items that are readable records, each as its own data. @param {unknown} list @returns {any[]} */
const records = (list) => values(list).flatMap((item) => {
  const data = isRecord(item) && ownData(item);
  return data ? [data] : [];
});

/** @param {unknown} surface @returns {Surface | undefined} */
function canonicalSurface(surface) {
  if (surface === 'mail') return 'email';
  if (typeof surface === 'string' && Object.hasOwn(SHELLS, surface)) return /** @type {Surface} */ (surface);
}

/**
 * Resolve a preview for the current source revision. Supply the verified checkpoint for that revision and view.
 * The taste journal supplies the reviewed candidate. Switching to Stage 1 reads only the supplied checkpoint.
 * Inputs and the journal are read as own data: a prototype, an accessor or a proxy trap supplies nothing.
 * @template T @param {SurfaceInput} surface @param {Stage} stage @param {PreviewInputs<T>} inputs
 */
export function planPreviewStage(surface, stage, inputs) {
  const target = canonicalSurface(surface);
  if (!target) throw new RangeError('Unknown Tier-1 surface');
  const { sourceRev, checkpoint, taste } = ownRecord(inputs);
  /** @param {FallbackReason | null} reason */
  const safe = (reason) => ({ stage: /** @type {const} */ (1), ir: checkpoint, reason });
  if (stage === 1) return safe(null);
  if (stage !== 2) throw new RangeError('Unknown preview stage');

  if (!taste) return safe('missing-taste');
  const { head, entries, active } = ownRecord(taste);
  const { sourceRev: rev, surface: view } = ownRecord(head);
  if (rev !== sourceRev) return safe('stale-revision');
  if (canonicalSurface(view) !== target) return safe('wrong-surface');
  // Only an own index below the list's own length is an entry: never '-1', '1.5' or one a proxy invents past it.
  const length = ownLength(entries);
  const items = ownItems(entries).filter(([at]) => at < length);
  const valid = Number.isSafeInteger(active) && active >= 0 && active < length;
  const entry = ownRecord(valid ? items.find(([at]) => at === active)?.[1] : undefined);
  if (entry.kind === 'iteration') return { stage: /** @type {const} */ (2), ir: entry.candidate, reason: null };
  return safe(ownRecord(items.at(-1)?.[1]).kind === 'iteration' ? 'rejected-taste' : 'missing-taste');
}

/** @param {Record<string, unknown>} tree Own data. @returns {Block[]} */
function treeBlocks(tree) {
  if (isList(tree.sections)) return records(tree.sections).flatMap(treeBlocks);
  if (!isList(tree.blocks)) throw new TypeError('Expected an ordered block list');
  return records(tree.blocks).flatMap((block) => {
    const children = isList(block.blocks) ? treeBlocks(block) : [];
    return (block.type ?? block.kind) === 'section' ? children : [block, ...children];
  });
}

/**
 * Read a native Mail or TUI projection, or the ordered Universal Block tree used for Web and taste translation.
 * Every block comes back as its own data, so no later read reaches a prototype or runs an accessor.
 * @param {unknown} ir @returns {Block[]}
 */
function viewBlocks(ir) {
  const view = isRecord(ir) ? ownData(ir) : null;
  if (view) {
    if (isList(view.blocks) || isList(view.sections)) return treeBlocks(view);
    if (isList(view.chunks)) {
      return records(view.chunks).flatMap(({ nodes }) => records(nodes).map(({ id, type, content, boundFields }) => ({
        id, type, binding: ownRecord(content).binding,
        boundFieldRefs: records(boundFields).map(({ field }) => ownRecord(field).name),
      })));
    }
    if (isList(view.nodes)) return records(view.nodes).flatMap(({ block }) => records([block]));
  }
  throw new TypeError('Expected a Tier-1 preview with blocks in reading order');
}

/** @param {Block | undefined} block @returns {string[]} */
function fieldsOf(block) {
  const { binding, intent, boundFieldRefs } = ownRecord(block);
  return [ownRecord(binding).field, ...values(ownRecord(intent).boundFieldRefs),
    ...values(boundFieldRefs).map((ref) => isRecord(ref) ? ownRecord(ref).field : ref)].filter((f) => fieldPath(f));
}

/** @param {InspectorIntent} intent Own data. @param {Block[]} source @param {Block[]} blocks
 * @param {string[]} selected */
function resolveInspector(intent, source, blocks, selected) {
  const [first] = selected;
  const id = intent.blockId ?? first;
  const preferred = blocks.find((block) => block.id === id);
  const selectedBlock = blocks.find((block) => block.id === first);
  const original = source.find((block) => block.id === id);
  const fields = [...fieldsOf(original), ...fieldsOf(preferred)];
  const field = fieldPath(intent.field) ? intent.field : fields.length ? fields[0] : undefined;
  /** @param {Block} block */
  const matches = (block) => fieldsOf(block).includes(field);
  const bound = field === undefined ? undefined :
    [preferred, selectedBlock].find(matches) ?? blocks.find(matches);
  const block = bound ?? preferred ?? selectedBlock;
  return block ? { blockId: block.id, field: bound ? field : null } : null;
}

/** @param {string[]} order @param {number} progress */
function anchorIn(order, progress) {
  if (!order.length) return null;
  const position = progress * order.length;
  const index = Math.min(Math.floor(position), order.length - 1);
  return { blockId: order[index], index, offset: position - index };
}

/**
 * Plan a view transition over the same canonical document and a supplied destination checkpoint.
 * A new surface opens at Stage 1 by default. A same-surface request keeps its stage unless specified.
 * Pass the returned state to the next switch. It carries the requested selection and focus through projections
 * where those blocks or bindings are absent. The result resolves them against the actual destination view.
 * Scroll progress is the fraction of the reading order already traversed, with equal weight per block.
 * Every input is read as own data: a key the caller left out never comes from a prototype, a proxy trap or getter.
 * @template Doc, Checkpoint
 * @param {Doc} doc @param {SurfaceState} current @param {Destination} request
 * @param {PreviewInputs<Checkpoint>} inputs
 */
export function planSurfaceSwitch(doc, current, request, inputs) {
  const now = ownRecord(current);
  const asked = ownRecord(request);
  const from = canonicalSurface(now.surface);
  const to = canonicalSurface(asked.surface ?? now.surface);
  if (!from || !to) throw new RangeError('Unknown Tier-1 surface');

  const shell = planShellSwitch(doc, SHELLS[from], SHELLS[to]);
  const stage = now.stage ?? 1;
  const preview = planPreviewStage(to, asked.stage ?? (from === to ? stage : 1), inputs);
  const blocks = viewBlocks(preview.ir);
  const source = viewBlocks(doc);
  const sourceView = /** @type {Section} */ ({ blocks: source });
  const targetView = /** @type {Section} */ ({ blocks });
  const selected = filterSelection(sourceView, /** @type {string[]} */ (values(now.selected)), ALL);
  const selection = filterSelection(targetView, selected, ALL);
  const intent = ownRecord(now.inspector);
  if (intent.blockId === undefined && selected.length) intent.blockId = selected[0];
  const inspector = now.inspector ? { ...intent } : null;
  const progress = now.scrollProgress;
  const scrollProgress = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const { capabilities } = shell.to;
  const focus = inspector && capabilities.inspector ? resolveInspector(intent, source, blocks, selection) : null;
  const unavailable = Object.entries(capabilities).flatMap(([capability, enabled]) => enabled ? [] : [{
    code: 'capability-unavailable', capability, message: 'This action is unavailable in the active shell.',
  }]);
  const inspectorFocus = focus && { ...focus, readOnly: (focus.field !== null && !capabilities.fieldBinding) ||
    shell.warnings.some(({ blockId }) => blockId === focus.blockId) };
  const state = { surface: to, stage: preview.stage, selected, inspector, scrollProgress };
  return {
    ...shell, preview, state, selection, inspectorFocus,
    scrollAnchor: anchorIn(readingOrder(targetView), scrollProgress),
    warnings: [...shell.warnings, ...unavailable],
    reverse: { surface: from, stage },
    recovery: { checkpoint: { surface: to, stage: /** @type {const} */ (1) },
      web: /** @type {const} */ ({ surface: 'web', stage: 1 }) },
  };
}
