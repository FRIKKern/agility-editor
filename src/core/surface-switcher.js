import { currentTaste } from '../history/taste-journal.js';
import { fieldPath, isRecord } from '../model/binding.js';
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

/** @param {unknown} surface @returns {Surface | undefined} */
function canonicalSurface(surface) {
  if (surface === 'mail') return 'email';
  if (typeof surface === 'string' && Object.hasOwn(SHELLS, surface)) return /** @type {Surface} */ (surface);
}

/**
 * Resolve a preview for the current source revision. Supply the verified checkpoint for that revision and view.
 * The taste journal supplies the reviewed candidate. Switching to Stage 1 reads only the supplied checkpoint.
 * @template T @param {SurfaceInput} surface @param {Stage} stage @param {PreviewInputs<T>} inputs
 */
export function planPreviewStage(surface, stage, inputs) {
  const target = canonicalSurface(surface);
  if (!target) throw new RangeError('Unknown Tier-1 surface');
  /** @param {FallbackReason | null} reason */
  const safe = (reason) => ({ stage: /** @type {const} */ (1), ir: inputs.checkpoint, reason });
  if (stage === 1) return safe(null);
  if (stage !== 2) throw new RangeError('Unknown preview stage');

  const { sourceRev, taste } = inputs;
  if (!taste) return safe('missing-taste');
  if (taste.head.sourceRev !== sourceRev) return safe('stale-revision');
  if (canonicalSurface(taste.head.surface) !== target) return safe('wrong-surface');
  const preview = currentTaste(taste);
  if (preview.stage === 2) return { stage: /** @type {const} */ (2), ir: preview.ir, reason: null };
  const last = taste.entries.at(-1);
  return safe(last?.kind === 'iteration' ? 'rejected-taste' : 'missing-taste');
}

/** @param {Record<string, unknown>} tree @returns {Block[]} */
function treeBlocks(tree) {
  if (Array.isArray(tree.sections)) return tree.sections.flatMap(treeBlocks);
  if (!Array.isArray(tree.blocks)) throw new TypeError('Expected an ordered block list');
  return tree.blocks.flatMap((block) => {
    const children = Array.isArray(block.blocks) ? treeBlocks(block) : [];
    return (block.type ?? block.kind) === 'section' ? children : [block, ...children];
  });
}

/**
 * Read a native Mail or TUI projection, or the ordered Universal Block tree used for Web and taste translation.
 * @param {unknown} ir @returns {Block[]}
 */
function viewBlocks(ir) {
  if (isRecord(ir)) {
    if (Array.isArray(ir.blocks) || Array.isArray(ir.sections)) return treeBlocks(ir);
    if (Array.isArray(ir.chunks)) {
      return ir.chunks.flatMap(({ nodes }) => nodes.map(({ id, type, content, boundFields }) => ({
        id, type, binding: content.binding, boundFieldRefs: boundFields.map(({ field }) => field.name),
      })));
    }
    if (Array.isArray(ir.nodes)) return ir.nodes.map(({ block }) => block);
  }
  throw new TypeError('Expected a Tier-1 preview with blocks in reading order');
}

/** @param {Block | undefined} block @returns {string[]} */
function fieldsOf(block) {
  const intent = isRecord(block?.intent) ? block.intent.boundFieldRefs : undefined;
  const refs = Array.isArray(block?.boundFieldRefs) ? block.boundFieldRefs : [];
  return [block?.binding?.field, ...(Array.isArray(intent) ? intent : []),
    ...refs.map((ref) => isRecord(ref) ? ref.field : ref)].filter((field) => fieldPath(field));
}

/** @param {InspectorIntent} intent @param {Block[]} source @param {Block[]} blocks @param {string[]} selected */
function resolveInspector(intent, source, blocks, selected) {
  const id = intent.blockId ?? selected[0];
  const preferred = blocks.find((block) => block.id === id);
  const selectedBlock = blocks.find((block) => block.id === selected[0]);
  const original = source.find((block) => block.id === id);
  const field = fieldPath(intent.field) ? intent.field : fieldsOf(original)[0] ?? fieldsOf(preferred)[0];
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
 * @template Doc, Checkpoint
 * @param {Doc} doc @param {SurfaceState} current @param {Destination} request
 * @param {PreviewInputs<Checkpoint>} inputs
 */
export function planSurfaceSwitch(doc, current, request, inputs) {
  const from = canonicalSurface(current.surface);
  const to = canonicalSurface(request.surface ?? current.surface);
  if (!from || !to) throw new RangeError('Unknown Tier-1 surface');

  const shell = planShellSwitch(doc, SHELLS[from], SHELLS[to]);
  const stage = current.stage ?? 1;
  const preview = planPreviewStage(to, request.stage ?? (from === to ? stage : 1), inputs);
  const blocks = viewBlocks(preview.ir);
  const source = viewBlocks(doc);
  const sourceView = /** @type {Section} */ ({ blocks: source });
  const targetView = /** @type {Section} */ ({ blocks });
  const selected = filterSelection(sourceView, current.selected ?? []);
  const selection = filterSelection(targetView, selected);
  const inspector = current.inspector ? { ...current.inspector } : null;
  if (inspector && inspector.blockId === undefined && selected.length) inspector.blockId = selected[0];
  const progress = current.scrollProgress;
  const scrollProgress = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const { capabilities } = shell.to;
  const focus = inspector && capabilities.inspector ? resolveInspector(inspector, source, blocks, selection) : null;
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
