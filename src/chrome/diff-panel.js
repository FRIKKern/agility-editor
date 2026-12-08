import { blockLabel } from '../canvas/grid.js';
import { isRecord } from '../model/binding.js';
import { detectConcurrentConflicts, diffDocs } from '../ops/doc-diff.js';
import { createChromeButton } from './button.js';

/** @typedef {Parameters<typeof diffDocs>[0]} Snapshot */
/** @typedef {NonNullable<Snapshot['blocks']>[number]} Block */
/** @typedef {ReturnType<typeof diffDocs>[number]} Change */
/** @typedef {ReturnType<typeof detectConcurrentConflicts>['conflicts'][number]} Conflict */
/** @typedef {{
 *   onSelectBlock?: (id: string) => void,
 *   onResolveConflict?: (conflict: Conflict, choice: 'mine' | 'incoming') => void,
 * }} Options */
/** @typedef {{
 *   section?: { blocks?: readonly Block[] | null } | null,
 *   beforeDoc?: Snapshot | null, afterDoc?: Snapshot | null,
 *   baseDoc?: Snapshot | null, leftDoc?: Snapshot | null, rightDoc?: Snapshot | null,
 *   readOnly?: boolean,
 * }} ReviewState */

const CHANGE_TEXT = {
  'block-added': 'Block added',
  'block-removed': 'Block removed',
  'block-content': 'Block content updated',
  placement: 'Block placement updated',
  'frame-settings': 'Layout settings updated',
  'field-schema': 'Document field definition updated',
  'field-binding': 'Document field link updated',
  'field-value': 'Document field value updated',
  'author-intent': 'Editing preferences updated',
};

const INTENT_TEXT = {
  'reading-order': 'Reading order updated',
  parent: 'Block moved to another section',
  layout: 'Section layout updated',
  relations: 'Block arrangement updated',
  pin: 'Layout pin updated',
};

/** @param {Block} block */
function editorialLabel(block) {
  const label = blockLabel(block);
  if (label === block.id) return '';
  const chars = [...label.replace(/\s+/g, ' ')];
  return chars.length > 48 ? `${chars.slice(0, 47).join('').trimEnd()}…` : chars.join('');
}

/** @param {readonly Block[] | null | undefined} blocks */
function presentBlocks(blocks) {
  return Array.isArray(blocks) ? blocks.filter((block) => typeof block?.id === 'string') : [];
}

/** Prepare the collections the diff walks, retaining the available parts of a sparse snapshot.
 * @param {Snapshot | null | undefined} snapshot
 * @returns {{ snapshot: Snapshot, labels: Map<string, string> } | undefined}
 */
function prepareSnapshot(snapshot) {
  if (!isRecord(snapshot)) return;
  /** @type {Map<string, string>} */ const labels = new Map();

  /** @param {Block} block @returns {Block} */
  function visit(block) {
    const label = editorialLabel(block);
    if (label) labels.set(block.id, label);
    const { blocks, layout } = block;
    return {
      ...block,
      blocks: Array.isArray(blocks) ? presentBlocks(blocks).map(visit) : undefined,
      layout: isRecord(layout) ? {
        ...layout,
        frames: Object.fromEntries(Object.entries(layout.frames ?? {}).filter(([, frame]) => isRecord(frame))),
      } : undefined,
    };
  }

  const { schema } = snapshot;
  const source = schema?.fields == null ? snapshot : {
    ...snapshot,
    schema: {
      ...schema,
      fields: Array.isArray(schema.fields) ? schema.fields.filter((field) => typeof field?.name === 'string') : [],
    },
  };
  if (source.type === 'section' && typeof source.id === 'string') {
    return { snapshot: visit(/** @type {Block} */ (source)), labels };
  }
  const roots = source.sections ?? source.blocks ?? [source.section];
  return { snapshot: { ...source, sections: presentBlocks(roots).map(visit) }, labels };
}

/** @param {Change} change */
function targetId({ blockId, sectionId }) {
  return blockId ?? sectionId;
}

/** @param {Conflict} conflict */
function conflictText({ kind, left, right }) {
  switch (kind) {
    case 'edit-vs-delete':
      return left.after === undefined ? 'You removed an item the incoming edit changes'
        : 'The incoming edit removes an item you changed';
    case 'same-field-binding-divergence':
      return left.kind === 'field-binding' ? 'Both edits change the same document field link differently'
        : 'Both edits change the same document field differently';
    case 'same-frame-placement-overlap':
      return left.blockId !== right.blockId ? 'The two edits place blocks in overlapping positions'
        : 'Both edits change the same layout differently';
    case 'same-block-content':
      return 'Both edits make different changes to the same item';
  }
}

/** @param {string} text @param {string[]} labels */
function describe(text, labels) {
  return labels.length ? `${text} — ${labels.join(' and ')}` : text;
}

/** @param {Document} doc @param {string} label */
function reviewGroup(doc, label) {
  const group = doc.createElement('div');
  const summary = doc.createElement('p');
  summary.setAttribute('role', 'status');
  const list = doc.createElement('ul');
  list.setAttribute('aria-label', label);
  group.append(summary, list);
  return { group, summary, list };
}

/** @param {ReturnType<typeof reviewGroup>} group @param {string} message @param {HTMLElement[]} rows */
function renderGroup({ summary, list }, message, rows) {
  if (summary.textContent !== message) summary.textContent = message;
  list.hidden = rows.length === 0;
  list.replaceChildren();
  for (const row of rows) list.append(row);
}

/** @param {Document} doc @param {Options} [options] */
export function createDiffPanel(doc, { onSelectBlock, onResolveConflict } = {}) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-diff-panel';
  panel.setAttribute('aria-label', 'Document review');
  const changesGroup = reviewGroup(doc, 'Changes');
  const conflictsGroup = reviewGroup(doc, 'Conflicts');
  panel.append(changesGroup.group, conflictsGroup.group);

  /** @param {ReviewState | null} [state] */
  function sync(state) {
    const { section, beforeDoc, afterDoc, baseDoc, leftDoc, rightDoc, readOnly } = state ?? {};
    const before = prepareSnapshot(beforeDoc), after = prepareSnapshot(afterDoc);
    const changes = before && after ? diffDocs(before.snapshot, after.snapshot) : [];
    const directBlocks = new Map(presentBlocks(section?.blocks).map((block) => [block.id, block]));
    let added = 0, removed = 0;
    const changeRows = changes.map((change) => {
      const { kind, property } = change;
      if (kind === 'block-added') added++;
      if (kind === 'block-removed') removed++;
      const row = doc.createElement('li');
      const id = targetId(change);
      const activeBlock = directBlocks.get(id);
      const label = after.labels.get(id) || before.labels.get(id) || (activeBlock && editorialLabel(activeBlock));
      const detail = kind === 'author-intent' ? INTENT_TEXT[property] ?? CHANGE_TEXT[kind] : CHANGE_TEXT[kind];
      row.textContent = describe(detail, label ? [label] : []);
      if (onSelectBlock && activeBlock) {
        const select = createChromeButton(doc, `Select ${editorialLabel(activeBlock) || 'block'}`, () => {
          if (row.parentNode === changesGroup.list) onSelectBlock(id);
        });
        select.setDisabled(false);
        row.append(' ', select.host);
      }
      return row;
    });
    const updated = changes.length - added - removed;
    renderGroup(changesGroup, changes.length ? `${added} added, ${removed} removed, ${updated} updated.`
      : 'No changes to review.', changeRows);

    const base = prepareSnapshot(baseDoc), left = prepareSnapshot(leftDoc), right = prepareSnapshot(rightDoc);
    const conflicts = base && left && right ? detectConcurrentConflicts(base.snapshot, left.snapshot, right.snapshot)
      .conflicts : [];
    const disabledReason = readOnly ? 'This document is read-only.'
      : onResolveConflict ? '' : 'Conflict resolution is unavailable.';
    const conflictRows = conflicts.map((conflict) => {
      const { kind, left: mine, right: incoming } = conflict;
      const targets = kind === 'edit-vs-delete' ? [mine.after === undefined ? mine : incoming] : [mine, incoming];
      const labels = new Set(targets.map(targetId).map((id) =>
        base.labels.get(id) || left.labels.get(id) || right.labels.get(id)).filter(Boolean));
      const row = doc.createElement('li');
      row.textContent = describe(conflictText(conflict), [...labels]);
      for (const [choice, label] of /** @type {const} */ ([['mine', 'Keep mine'], ['incoming', 'Use incoming']])) {
        const action = createChromeButton(doc, label, () => {
          if (row.parentNode === conflictsGroup.list) onResolveConflict?.(conflict, choice);
        });
        action.setDisabled(Boolean(disabledReason));
        if (disabledReason) action.host.title = action.slot.title = disabledReason;
        row.append(' ', action.host);
      }
      return row;
    });
    const count = conflicts.length;
    renderGroup(conflictsGroup, count ? `${count} ${count === 1 ? 'conflict' : 'conflicts'} to review.`
      : 'No conflicts found.', conflictRows);
  }

  sync();
  return { panel, sync };
}
