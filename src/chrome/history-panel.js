import { titleOf } from '../history/labels.js';
import { PERSON } from '../history/stack.js';
import { createChromeButton } from './button.js';

/** @typedef {{ rev?: string, label?: string, editLabel?: string, actor?: string }} Step */
/** @typedef {readonly (Step | null | undefined)[]} Steps */
/** @typedef {{ undoSteps?: Steps, redoSteps?: Steps, currentRev?: string,
 *   busy?: boolean, readOnly?: boolean }} State */
/** @typedef {{ targetRev: string, stepIndex: number, revertedCount: number }} Restore */
/** @typedef {{ onUndo?: () => void, onRedo?: () => void, onRestore?: (request: Restore) => void }} Options */

/** @param {unknown} value */
const named = (value) => typeof value === 'string' && value.trim() ? value : '';

/** @param {Steps} steps */
function historyRows(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((step, stepIndex) => {
    if (!step || typeof step !== 'object' || Array.isArray(step)) return [];
    const label = named(step.label);
    const editLabel = named(step.editLabel);
    return [{
      stepIndex, rev: named(step.rev), label: editLabel || label || 'Edit',
      actionLabel: label || editLabel, actor: named(step.actor),
    }];
  });
}

/**
 * Builds a standalone panel. Both stacks are nearest first, like history.steps().
 * A restore targets the revision after the selected edit. Its index is in the supplied Undo stack.
 * The host sends the restore with currentRev as its write fence and syncs whenever that revision changes.
 * @param {Document} doc
 * @param {Options} [options]
 */
export function createHistoryPanel(doc, { onUndo, onRedo, onRestore } = {}) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-history-panel';
  panel.setAttribute('aria-label', 'History');

  const toolbar = doc.createElement('ui-toolbar');
  toolbar.dataset.slot = 'toolbar';
  toolbar.setAttribute('aria-label', 'History actions');
  const undo = createChromeButton(doc, 'Undo', () => onUndo?.());
  const redo = createChromeButton(doc, 'Redo', () => onRedo?.());
  toolbar.append(undo.host, redo.host);

  const empty = doc.createElement('p');
  empty.textContent = 'No edits yet.';
  const timeline = doc.createElement('ol');
  timeline.setAttribute('aria-label', 'Edit history');
  const preview = doc.createElement('div');
  preview.setAttribute('role', 'status');

  /** @type {{ request: Restore, label: string } | null} */ let selected = null;
  let locked = false;
  let head = '';
  let timelineKey = '';
  const restore = createChromeButton(doc, 'Restore revision', () => {
    if (!selected || locked || !head) return;
    const { request } = selected;
    selected = null;
    syncPreview();
    onRestore?.(request);
  });
  panel.append(toolbar, empty, timeline, preview, restore.host);

  function syncPreview() {
    const count = selected?.request.revertedCount ?? 0;
    const edits = count === 1 ? 'edit' : 'edits';
    const message = selected ? `Restore “${selected.label}”? This will revert ${count} newer ${edits}.` : '';
    if (preview.textContent !== message) preview.textContent = message;
    restore.setDisabled(locked || !head || !onRestore || count === 0);
  }

  /**
   * @param {ReturnType<typeof historyRows>[number]} step
   * @param {{ current?: boolean, undone?: boolean, revertedCount?: number }} [state]
   */
  function rowFor(step, { current = false, undone = false, revertedCount = 0 } = {}) {
    const row = doc.createElement('li');
    const actor = step.actor === PERSON ? 'Human' : step.actor ? `Agent ${step.actor}` : 'Unknown actor';
    const label = `${step.label} · ${actor}`;
    if (step.rev && revertedCount > 0) {
      const pick = createChromeButton(doc, label, () => {
        if (!timeline.contains(row)) return;
        selected = { label: step.label, request: { targetRev: step.rev, stepIndex: step.stepIndex, revertedCount } };
        syncPreview();
      });
      pick.setDisabled(false);
      row.append(pick.host);
    } else {
      row.textContent = label;
      if (current) {
        row.setAttribute('aria-current', 'step');
        row.textContent += ' · Current revision';
      }
      if (undone) row.textContent += ' · Undone';
    }
    return row;
  }

  /** @param {State} [state] */
  function sync(state) {
    const { undoSteps, redoSteps, currentRev, busy, readOnly } = state ?? {};
    const applied = historyRows(undoSteps);
    const undone = historyRows(redoSteps);
    locked = Boolean(busy || readOnly);
    head = named(currentRev);

    undo.setDisabled(locked || !onUndo || !applied.length);
    redo.setDisabled(locked || !onRedo || !undone.length);
    undo.slot.title = titleOf('undo', applied[0]?.actionLabel ?? '');
    redo.slot.title = titleOf('redo', undone[0]?.actionLabel ?? '');

    const key = JSON.stringify([head, applied, undone]);
    if (key !== timelineKey) {
      // A preview is only valid for the history and revision the selection was made against.
      timelineKey = key;
      selected = null;
      const current = Math.max(0, applied.findIndex((step) => step.rev && step.rev === head));
      const rows = undone.toReversed().map((step) => rowFor(step, { undone: true }));
      if (!applied.length && undone.length) {
        const base = doc.createElement('li');
        base.setAttribute('aria-current', 'step');
        base.textContent = 'Current revision';
        rows.push(base);
      }
      rows.push(...applied.map((step, index) =>
        rowFor(step, { current: index === current, revertedCount: index - current })));
      timeline.replaceChildren(...rows);
      timeline.hidden = rows.length === 0;
      empty.hidden = rows.length > 0;
    }
    syncPreview();
  }

  sync();
  return { panel, sync };
}
