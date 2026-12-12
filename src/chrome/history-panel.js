import { PERSON } from '../history/stack.js';
import { saidOf } from '../history/step-said.js';
import { createChromeButton } from './button.js';

/** @typedef {{ rev?: string, prevRev?: string, label?: string, editLabel?: string, actor?: string }} Step */
/** @typedef {readonly (Step | null | undefined)[]} Steps */
/** @typedef {import('../core/agent-sync.js').Loss} Loss */
/** @typedef {import('../core/agent-sync.js').RestoreOffer} RestoreOffer */
/** @typedef {{ undoSteps?: Steps, redoSteps?: Steps, currentRev?: string,
 *   restoreOffer?: RestoreOffer, busy?: boolean, readOnly?: boolean }} State */
/** @typedef {{ targetRev: string, stepIndex: number, revertedCount: number, losses?: Loss[] }} Restore */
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
      stepIndex, rev: named(step.rev), prevRev: named(step.prevRev), label: editLabel || label || 'Edit',
      actionLabel: label || editLabel, actor: named(step.actor),
    }];
  });
}

/** @param {Loss} loss */
function lossText({ path, current, restored }) {
  const field = path.map((part, index) => typeof part === 'string' && /^[A-Za-z_$][\w$]*$/.test(part)
    ? `${index ? '.' : ''}${part}` : `[${JSON.stringify(part)}]`).join('');
  return `${field} changes from ${JSON.stringify(current) ?? '(absent)'} to ${JSON.stringify(restored) ?? '(absent)'}`;
}

/** @param {Document} doc @param {string} label @param {() => void} onPress */
function createToolbarButton(doc, label, onPress) {
  const host = doc.createElement('ui-toolbar-button');
  host.setAttribute('aria-label', label);
  const slot = doc.createElement('span');
  slot.dataset.slot = 'toolbar-button';
  slot.textContent = label;
  host.append(slot);

  /** @param {boolean} disabled */
  function setDisabled(disabled) {
    host.toggleAttribute('disabled', disabled);
    slot.toggleAttribute('data-disabled', disabled);
  }

  slot.addEventListener('click', () => {
    if (!host.hasAttribute('disabled')) onPress();
  });
  return { host, slot, setDisabled };
}

/**
 * Builds a standalone panel. Both stacks are nearest first, like history.steps().
 * A restore targets the revision after the selected edit, or before it when given a matching agent restore offer.
 * The index and reverted count refer to the supplied Undo history. An agent offer also reports human field losses.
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
  const undo = createToolbarButton(doc, 'Undo', () => onUndo?.());
  const redo = createToolbarButton(doc, 'Redo', () => onRedo?.());
  toolbar.append(undo.host, redo.host);

  const empty = doc.createElement('p');
  empty.textContent = 'No edits yet.';
  const timeline = doc.createElement('ol');
  timeline.setAttribute('aria-label', 'Edit history');
  const preview = doc.createElement('div');
  preview.setAttribute('role', 'status');
  const summary = doc.createElement('span');
  const lossList = doc.createElement('ul');
  lossList.hidden = true;
  preview.append(summary, lossList);

  /** @type {{ request: Restore, label: string } | null} */ let selected = null;
  let shown = selected;
  /** @type {Map<number, ReturnType<typeof createChromeButton>>} */ const picks = new Map();
  let locked = false;
  let head = '';
  let timelineKey = '';
  const restore = createChromeButton(doc, 'Restore revision', () => {
    if (!selected || locked || !head) return;
    const { request } = selected;
    selected = null;
    syncPreview();
    onRestore?.(structuredClone(request));
  });
  restore.host.hidden = !onRestore;
  // A host that steps Undo and Redo elsewhere gives neither: the panel is then the named steps alone.
  if (onUndo || onRedo) panel.append(toolbar);
  panel.append(empty, timeline, preview, restore.host);

  function syncPreview() {
    const disabled = locked || !head || !onRestore;
    for (const [index, pick] of picks) {
      const active = index === selected?.request.stepIndex;
      pick.slot.setAttribute('aria-pressed', String(active));
      pick.slot.toggleAttribute('data-selected', active);
      pick.setDisabled(disabled);
    }
    restore.setDisabled(disabled || !selected);
    restore.slot.title = selected ? 'Restore revision' : 'Select an earlier revision to restore';
    if (shown === selected) return;
    shown = selected;
    const { revertedCount: count, losses } = selected?.request ?? {};
    const edits = count === 1 ? 'edit' : 'edits';
    const label = selected?.label;
    let message = '';
    if (losses) {
      message = `Restore the revision before “${label}”? This will revert ${count} recorded ${edits}. `;
      message += losses.length ? 'Your changes that will be lost' : 'None of your changes will be lost.';
    } else if (selected) {
      message = `Restore “${label}”? This will revert ${count} newer ${edits}.`;
    }
    summary.textContent = message;
    lossList.replaceChildren(...(losses ?? []).map((loss) => {
      const item = doc.createElement('li');
      item.textContent = lossText(loss);
      return item;
    }));
    lossList.hidden = !losses?.length;
  }

  /**
   * @param {ReturnType<typeof historyRows>[number]} step
   * @param {{ current?: boolean, undone?: boolean, request?: Restore }} [state]
   */
  function rowFor(step, { current = false, undone = false, request } = {}) {
    const row = doc.createElement('li');
    // The person reading made their own edits, so only an agent's edits name who made them.
    const actor = step.actor && step.actor !== PERSON ? `Agent ${step.actor}` : '';
    const label = actor ? `${step.label} · ${actor}` : step.label;
    if (request) {
      const pick = createChromeButton(doc, label, () => {
        if (!timeline.contains(row)) return;
        selected = { label: step.label, request };
        syncPreview();
      });
      picks.set(step.stepIndex, pick);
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
    const { undoSteps, redoSteps, currentRev, restoreOffer, busy, readOnly } = state ?? {};
    const applied = historyRows(undoSteps);
    const undone = historyRows(redoSteps);
    locked = Boolean(busy || readOnly);
    head = named(currentRev);

    undo.setDisabled(locked || !onUndo || !applied.length);
    redo.setDisabled(locked || !onRedo || !undone.length);
    for (const [button, side, step] of /** @type {const} */ ([[undo, 'undo', applied[0]], [redo, 'redo', undone[0]]])) {
      const said = saidOf(side, step?.actionLabel ?? '');
      button.slot.title = said;
      // An empty description is no description: a button with no step is just its name.
      button.slot.setAttribute('aria-description', step?.actionLabel ? said : '');
    }

    const offer = head && restoreOffer?.ifRev === head && named(restoreOffer.targetRev)
      && restoreOffer.targetRev !== head ? restoreOffer : undefined;
    const key = JSON.stringify([head, applied, undone, offer]);
    if (key !== timelineKey) {
      // A preview is only valid for the history and revision the selection was made against.
      timelineKey = key;
      selected = null;
      picks.clear();
      let current = applied.findIndex((step) => head && step.rev === head);
      if (current < 0 && applied.length && (!head || applied.every((step) => !step.rev))) current = 0;
      const offerIndex = offer
        ? applied.findIndex((step, index) => index > current && step.prevRev === offer.targetRev) : -1;
      const rows = undone.toReversed().map((step) => rowFor(step, { undone: true }));
      if (current === -1 && (applied.length || undone.length)) {
        const currentRow = doc.createElement('li');
        currentRow.setAttribute('aria-current', 'step');
        // With every edit undone, the current revision is the page before them.
        currentRow.textContent = `${applied.length ? '' : 'Before your edits · '}Current revision`;
        rows.push(currentRow);
      }
      rows.push(...applied.map((step, index) => {
        const { rev, stepIndex } = step;
        if (index === offerIndex) {
          const request = {
            targetRev: offer.targetRev, stepIndex, revertedCount: index - Math.max(current, 0) + 1,
            losses: structuredClone(offer.lostHumanEdits),
          };
          return rowFor(step, { request });
        }
        if (current >= 0 && index > current && rev && (offerIndex < 0 || rev !== offer.targetRev)) {
          return rowFor(step, { request: { targetRev: rev, stepIndex, revertedCount: index - current } });
        }
        return rowFor(step, { current: index === current });
      }));
      timeline.replaceChildren(...rows);
      timeline.hidden = rows.length === 0;
      empty.hidden = rows.length > 0;
    }
    syncPreview();
  }

  sync();
  return { panel, sync };
}
