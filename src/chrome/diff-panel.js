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
  placement: 'Block position updated',
  'frame-settings': 'Layout settings updated',
  'field-schema': 'Document field settings updated',
  'field-binding': 'Document field binding updated',
  'field-value': 'Document field value updated',
  'author-intent': 'Layout preference updated',
};

const INTENT_TEXT = {
  'reading-order': 'Reading order updated',
  parent: 'Block moved to another section',
  layout: 'Section layout updated',
  relations: 'Block arrangement updated',
  pin: 'Fixed layout updated',
};

/** @param {Block} block */
function editorialLabel(block) {
  const label = blockLabel(block);
  return label === block.id ? '' : label.replace(/\s+/g, ' ');
}

/** @param {string} label */
function shortLabel(label) {
  const chars = [...label];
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

/** @param {string[]} labels */
function countLabels(labels) {
  /** @type {Map<string, number>} */ const counts = new Map();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return counts;
}

/** @param {Conflict} conflict */
function conflictText({ kind, left, right }) {
  switch (kind) {
    case 'edit-vs-delete':
      return left.after === undefined ? 'You removed an item that the incoming edit changed'
        : 'The incoming edit removed an item you changed';
    case 'same-field-binding-divergence':
      return left.kind === 'field-binding' ? 'Both edits change the same field binding differently'
        : 'Both edits changed the same document field';
    case 'same-frame-placement-overlap':
      return left.blockId !== right.blockId ? 'Both edits place blocks in overlapping positions'
        : 'Both edits changed the same layout';
    case 'same-block-content':
      return 'Both edits changed the same block';
  }
}

/** @param {Document} doc @param {string} label @param {string} id */
function reviewGroup(doc, label, id) {
  const group = doc.createElement('div');
  group.dataset.slot = 'agility-diff-group';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-labelledby', id);
  const heading = doc.createElement('h3');
  heading.id = id;
  heading.textContent = label;
  const summary = doc.createElement('p');
  summary.dataset.slot = 'agility-diff-summary';
  summary.setAttribute('role', 'status');
  const list = doc.createElement('ul');
  list.dataset.slot = 'agility-diff-list';
  list.setAttribute('aria-labelledby', id);
  group.append(heading, summary, list);
  return { group, summary, list };
}

/** @param {ReturnType<typeof reviewGroup>} group @param {string} message @param {HTMLElement[]} rows */
function renderGroup({ summary, list }, message, rows) {
  if (summary.textContent !== message) summary.textContent = message;
  list.hidden = rows.length === 0;
  list.replaceChildren();
  for (const row of rows) list.append(row);
}

let nextPanelId = 0;

/** @param {Document} doc @param {Options} [options] */
export function createDiffPanel(doc, { onSelectBlock, onResolveConflict } = {}) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-diff-panel';
  panel.setAttribute('aria-label', 'Document review');
  const id = `agility-diff-${++nextPanelId}`;
  const changesGroup = reviewGroup(doc, 'Changes', `${id}-changes`);
  const conflictsGroup = reviewGroup(doc, 'Conflicts', `${id}-conflicts`);
  panel.append(changesGroup.group, conflictsGroup.group);
  let destroyed = false;
  let generation = 0;

  /** @param {HTMLElement} row @param {HTMLElement} list @param {string} label @param {string} name
   * @param {string} title @param {() => void} press */
  function appendButton(row, list, label, name, title, press, disabled = false) {
    const current = generation;
    const { host, slot, setDisabled } = createChromeButton(doc, label, () => {
      if (destroyed || current !== generation || !panel.isConnected || list.parentNode?.parentNode !== panel) return;
      if (row.parentNode === list && host.parentNode === row && slot.parentNode === host) press();
    });
    host.setAttribute('aria-label', name);
    slot.setAttribute('aria-label', name);
    host.title = slot.title = title;
    setDisabled(disabled);
    row.append(' ', host);
  }

  /** @param {ReviewState | null} [state] */
  function sync(state) {
    if (destroyed) return;
    generation++;
    const { section, beforeDoc, afterDoc, baseDoc, leftDoc, rightDoc, readOnly } = state ?? {};
    const before = prepareSnapshot(beforeDoc), after = prepareSnapshot(afterDoc);
    const changes = before && after ? diffDocs(before.snapshot, after.snapshot) : [];
    const directBlocks = new Map(presentBlocks(section?.blocks).map((block) => [block.id, block]));

    /** @param {HTMLElement} row @param {HTMLElement} list @param {string} id */
    function appendSelect(row, list, id, suffix = '') {
      const block = directBlocks.get(id);
      if (!onSelectBlock || !block) return;
      const label = editorialLabel(block);
      const name = label ? `Select block ${label}` : 'Select block';
      appendButton(row, list, 'Select block', name + suffix, (label || name) + suffix, () => onSelectBlock(id));
    }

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
      row.textContent = label ? `${detail} — ${shortLabel(label)}` : detail;
      appendSelect(row, changesGroup.list, id);
      return row;
    });
    const total = changes.length;
    const counts = [[added, 'added'], [removed, 'removed'], [total - added - removed, 'updated']];
    const breakdown = counts.filter(([count]) => count).map(([count, kind]) => `${count} ${kind}`).join(', ');
    renderGroup(changesGroup, total ? `${total} ${total === 1 ? 'change' : 'changes'} to review (${breakdown}).`
      : 'No changes to review.', changeRows);

    const base = prepareSnapshot(baseDoc), left = prepareSnapshot(leftDoc), right = prepareSnapshot(rightDoc);
    const conflicts = base && left && right ? detectConcurrentConflicts(base.snapshot, left.snapshot, right.snapshot)
      .conflicts : [];
    const disabledReason = readOnly ? 'This document is read-only. Conflicts cannot be resolved.'
      : onResolveConflict ? '' : 'Conflict resolution is unavailable.';
    /** @type {Map<string, string>} */ const fieldTitles = new Map();
    for (const version of [right, left, base]) {
      for (const { name, title } of version?.snapshot.schema?.fields ?? []) {
        if (typeof title === 'string' && title.trim()) fieldTitles.set(name, title.trim().replace(/\s+/g, ' '));
      }
    }
    const contexts = conflicts.map(({ kind, left: mine, right: incoming }, index) => {
      const targets = kind === 'edit-vs-delete' ? [mine.after === undefined ? mine : incoming] : [mine, incoming];
      const labels = targets.map((target) => {
        if (target.field) return fieldTitles.get(target.field) || target.field;
        const id = targetId(target);
        const block = directBlocks.get(id);
        return base.labels.get(id) || left.labels.get(id) || right.labels.get(id) || (block && editorialLabel(block));
      });
      const label = [...new Set(labels.filter(Boolean))].join(' and ') || `conflict ${index + 1}`;
      return { label, field: targets[0].field };
    });
    const labelCounts = countLabels(contexts.map(({ label }) => label));
    const labels = contexts.map(({ label, field }) =>
      field && labelCounts.get(label) > 1 ? `${label} (${field})` : label);
    const contextCounts = countLabels(labels);
    const conflictRows = conflicts.map((conflict, index) => {
      const row = doc.createElement('li');
      const { list } = conflictsGroup;
      let context = labels[index];
      if (contextCounts.get(context) > 1) {
        // Avoid collisions with literal labels.
        while (contextCounts.has(context)) context += ` (conflict ${index + 1})`;
      }
      const suffix = labels[index] !== contexts[index].label ? ` — ${context}` : '';
      row.textContent = `${conflictText(conflict)} — ${context}`;
      const ids = new Set([targetId(conflict.left), targetId(conflict.right)]);
      for (const id of ids) appendSelect(row, list, id, suffix);
      appendButton(row, list, 'Keep mine', `Keep mine for ${context}`, (disabledReason || 'Keep your version') + suffix,
        () => onResolveConflict?.(conflict, 'mine'), Boolean(disabledReason));
      appendButton(row, list, 'Use incoming', `Use incoming for ${context}`,
        (disabledReason || 'Use the incoming version') + suffix, () => onResolveConflict?.(conflict, 'incoming'),
        Boolean(disabledReason));
      return row;
    });
    const count = conflicts.length;
    const summary = count ? `${count} ${count === 1 ? 'conflict' : 'conflicts'} to review.` : 'No conflicts found.';
    renderGroup(conflictsGroup, count && disabledReason ? `${summary} ${disabledReason}` : summary, conflictRows);
  }

  function destroy() {
    sync();
    destroyed = true;
  }

  sync();
  return { panel, sync, destroy };
}
