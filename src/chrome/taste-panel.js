import { buildStageMatrix, canPromoteSurface, planStageRollback } from '../core/stage-matrix.js';
import { evaluateTasteComparison } from '../core/taste-compare.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId } from '../model/surface-id.js';
import { TASTE_PRESETS, resolveTastePreset, applyTastePreset } from '../ops/taste-presets.js';
import { createChromeButton } from './button.js';

const SURFACES = { web: 'Web', email: 'Email', tui: 'Terminal' };
const KIN_LABELS = { sheet: 'Email sheet', wide: 'Wide terminal', compact: 'Compact preview' };
const VERDICTS = {
  'use-stage-2': 'Ready for Stage 2',
  'refine-stage-2': 'Needs refinement',
  'rollback-to-stage-1': 'Return to Stage 1',
};
const READ_ONLY = 'Read-only mode. Layout presets, promotion and rollback are unavailable.';
const PROMOTION_BLOCKED = 'All three surfaces need a Stage 1 checkpoint and passing checks before promotion.';
const CHECKPOINT_REQUIRED = 'A valid Stage 1 artifact is required to apply a preset.';
const presetItems = Object.keys(TASTE_PRESETS).map((value) => ({
  value, label: value.replace(/(^|-)([a-z])/g, (_, gap, letter) => (gap ? ' ' : '') + letter.toUpperCase()),
}));

const MARKUP = `
<section data-slot="agility-taste-panel" aria-label="Preview stage and taste comparison">
  <ui-field data-slot="field">
    <ui-field-label data-slot="field-label">Layout preset</ui-field-label>
    <ui-select data-slot="select" aria-label="Layout preset" disabled>
      <ui-select-trigger>
        <button type="button" data-slot="select-trigger" aria-label="Layout preset">
          <ui-select-value placeholder="Choose a preset"></ui-select-value>
        </button>
      </ui-select-trigger>
    </ui-select>
  </ui-field>
  <p role="status" aria-live="polite"></p>
  <table aria-label="Stage readiness">
    <thead><tr>
      <th scope="col">Surface</th><th scope="col">Parity</th><th scope="col">Accessibility</th>
      <th scope="col">Bindings</th><th scope="col">Stage actions</th>
    </tr></thead>
    <tbody></tbody>
  </table>
  <section aria-label="Taste comparison">
    <h2>Taste comparison</h2>
    <p data-slot="agility-taste-verdict"></p>
    <ul aria-label="Comparison issues" hidden></ul>
  </section>
</section>`;

/** @typedef {keyof typeof SURFACES} Surface */
/** @typedef {ReturnType<typeof evaluateTasteComparison>} Comparison */
/** @typedef {Partial<Parameters<typeof evaluateTasteComparison>[0]>} Captures */
/** @typedef {ReturnType<typeof createChromeButton>} ChromeButton */
/** @typedef {HTMLElement & {
 *   items: typeof presetItems, value: string | null, api?: { close: () => void }
 * }} PresetSelect */
/** @typedef {{ text: string, blockId?: string }} Finding */
/** @typedef {{
 *   surface?: import('../model/surface-id.js').SurfaceIdInput, preset?: string | null, checkpoint?: unknown,
 *   evidence?: unknown, web?: Captures, projections?: Captures, comparison?: Comparison,
 *   section?: { blocks?: readonly { id?: string }[] }, readOnly?: boolean
 * }} State */
/** @typedef {{
 *   onApplyPreset?: (result: ReturnType<typeof applyTastePreset>) => void,
 *   onPromote?: (surface: Surface) => void,
 *   onRollback?: (surface: Surface, plan: ReturnType<typeof planStageRollback>) => void,
 *   onSelectBlock?: (blockId: string) => void
 * }} Options */

/** @param {unknown} value */
const labelText = (value) => typeof value === 'string' ? value.trim() : '';
/** @template T @param {readonly T[]} [items] */
const list = (items) => Array.isArray(items) ? items : [];

/** @param {Captures} [captures] */
function snapshots(captures) {
  const { sheet, wide, compact } = captures ?? {};
  return { sheet, wide, compact };
}

/** @param {Comparison} comparison @param {Set<string>} directIds @returns {Finding[]} */
function comparisonFindings(comparison, directIds) {
  return list(comparison?.comparisons).flatMap((pair) => {
    const prefix = Object.hasOwn(KIN_LABELS, pair?.kin) ? `${KIN_LABELS[pair.kin]} · ` : '';
    /** @type {Finding[]} */
    const findings = list(pair?.issues).filter(Boolean).map(({ code, side, blockId, field }) => {
      const name = labelText(code).replaceAll('-', ' ').replace(/^./, (initial) => initial.toUpperCase());
      const context = [side === 'web' ? 'Web' : side === 'projection' ? 'Projection' : '',
        labelText(blockId), labelText(field)].filter(Boolean).join(' · ');
      return { text: prefix + (name || 'Needs review') + (context ? ` (${context})` : ''),
        blockId: directIds.has(blockId) ? blockId : undefined };
    });
    if (pair?.decision === 'refine-stage-2') {
      for (const [metric, message] of /** @type {const} */ ([
        [pair.aspect, 'Aspect ratio changed'],
        [pair.focalHierarchy, 'Focal hierarchy changed'],
        [pair.whitespaceRhythm, 'Spacing rhythm changed'],
      ])) {
        if (metric?.preserved === false) findings.push({ text: prefix + message });
      }
      for (const flourish of list(pair.flourishes)) {
        if (flourish?.decision === 'omit-cleanly' && flourish.reason !== 'removed') {
          findings.push({ text: prefix + 'Decorative detail needs adaptation' });
        }
      }
    }
    return findings;
  });
}

/** @param {ChromeButton} button @param {string} reason */
function syncButton(button, reason) {
  button.setDisabled(Boolean(reason));
  button.slot.title = reason;
}

/**
 * Build a controlled panel. The host supplies the active surface's Stage 1 artifact as `checkpoint`,
 * independent of the checkpoint identities in `evidence`. Callbacks hand changes back to the host.
 * @param {Document} doc @param {Options} [options]
 */
export function createTastePanel(doc, { onApplyPreset, onPromote, onRollback, onSelectBlock } = {}) {
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const parsed = new Parser().parseFromString(MARKUP, 'text/html');
  const element = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const select = /** @type {PresetSelect} */ (element.querySelector('ui-select'));
  const trigger = /** @type {HTMLButtonElement} */ (select.querySelector('button'));
  const status = element.querySelector('[role="status"]');
  const verdict = element.querySelector('[data-slot="agility-taste-verdict"]');
  const issues = element.querySelector('ul');
  const table = element.querySelector('tbody');
  const listeners = new AbortController();
  let matrix = buildStageMatrix();
  let readOnly = false;
  let syncingSelect = false;
  let renderedFindings = '';
  /** @type {{ surface?: Surface, checkpoint?: unknown, value?: string | null, reason?: string }} */
  let preset = {};

  const rows = /** @type {Surface[]} */ (Object.keys(SURFACES)).map((surface) => {
    const row = table.insertRow();
    const heading = doc.createElement('th');
    heading.scope = 'row';
    heading.textContent = SURFACES[surface];
    row.dataset.surface = surface;
    row.append(heading);
    const cells = [row.insertCell(), row.insertCell(), row.insertCell()];
    const actions = row.insertCell();
    const promote = createChromeButton(doc, 'Promote', () => {
      if (!listeners.signal.aborted && !readOnly && canPromoteSurface(matrix, surface)) onPromote?.(surface);
    });
    const rollback = createChromeButton(doc, 'Roll back', () => {
      if (listeners.signal.aborted || readOnly || !onRollback) return;
      const plan = planStageRollback(matrix, surface);
      if (plan.ok) onRollback(surface, plan);
    });
    promote.slot.setAttribute('aria-label', `Promote ${SURFACES[surface]}`);
    rollback.slot.setAttribute('aria-label', `Roll back ${SURFACES[surface]}`);
    actions.append(promote.host, rollback.host);
    return { surface, cells, promote, rollback };
  });

  function syncSelect() {
    syncingSelect = true;
    try {
      if (preset.reason) select.api?.close();
      if (select.value !== preset.value) {
        // BarkUI ignores value changes while the select is disabled.
        select.removeAttribute('disabled');
        select.value = preset.value;
      }
      select.toggleAttribute('disabled', Boolean(preset.reason));
      trigger.title = preset.reason;
    } finally {
      syncingSelect = false;
    }
  }

  select.items = presetItems;
  select.addEventListener('valuechange', () => {
    if (syncingSelect || preset.reason) return;
    const request = preset;
    // Read the committed value after BarkUI's cancellable change event.
    queueMicrotask(() => {
      const value = select.value;
      if (listeners.signal.aborted || request !== preset || value === preset.value || typeof value !== 'string') {
        return;
      }
      let result;
      try {
        result = applyTastePreset(preset.checkpoint, value, preset.surface);
      } catch {
        syncSelect();
        status.textContent = CHECKPOINT_REQUIRED;
        return;
      }
      preset.value = result.candidate.recipe.name;
      status.textContent = `${presetItems.find((item) => item.value === value).label} preview prepared.`;
      onApplyPreset(result);
    });
  }, { signal: listeners.signal });

  /** @param {State | null} [state] */
  function sync(state) {
    if (listeners.signal.aborted) return;
    const { checkpoint, evidence, section, comparison, web, projections, surface = 'web' } = state ?? {};
    readOnly = Boolean(state?.readOnly);
    matrix = buildStageMatrix(evidence);
    const id = isTier1Surface(surface) ? normalizeSurfaceId(surface) : undefined;
    const name = state?.preset;
    const value = id && typeof name === 'string' && Object.hasOwn(TASTE_PRESETS, name)
      ? resolveTastePreset(name, id).name : null;
    if (preset.surface !== id || preset.checkpoint !== checkpoint) select.api?.close();
    const reason = readOnly ? READ_ONLY : !onApplyPreset ? 'Preset changes are unavailable.'
      : !id ? 'Choose a Tier 1 surface.' : !isDataRecord(checkpoint) || !Object.keys(checkpoint).length
      ? CHECKPOINT_REQUIRED : '';
    preset = { surface: id, checkpoint, value, reason };
    syncSelect();

    const message = readOnly ? READ_ONLY : matrix.ready ? 'Tier 1 is ready for promotion.' : PROMOTION_BLOCKED;
    if (status.textContent !== message) status.textContent = message;
    for (const { surface, cells, promote, rollback } of rows) {
      const { parity, accessibility, bindings } = matrix.surfaces[surface].checks;
      [parity, accessibility, bindings].forEach((passed, index) => {
        cells[index].textContent = passed ? 'Passed' : 'Blocked';
      });
      const plan = planStageRollback(matrix, surface);
      syncButton(promote, readOnly ? READ_ONLY : !canPromoteSurface(matrix, surface) ? PROMOTION_BLOCKED
        : onPromote ? '' : 'Promotion is unavailable.');
      syncButton(rollback, readOnly ? READ_ONLY : !plan.ok ? 'No verified Stage 1 checkpoint is available.'
        : onRollback ? '' : 'Rollback is unavailable.');
    }

    const result = comparison ?? (web || projections
      ? evaluateTasteComparison(snapshots(web), snapshots(projections)) : null);
    const decision = result?.decision;
    verdict.textContent = Object.hasOwn(VERDICTS, decision) ? VERDICTS[decision] : 'No comparison available.';
    const directIds = new Set(onSelectBlock ? list(section?.blocks).map((block) => block?.id).filter(labelText) : []);
    const findings = comparisonFindings(result, directIds);
    const next = JSON.stringify(findings);
    if (next === renderedFindings) return;
    renderedFindings = next;
    issues.hidden = findings.length === 0;
    issues.replaceChildren(...findings.map(({ text, blockId }) => {
      const item = doc.createElement('li');
      item.textContent = text;
      if (blockId) {
        const button = createChromeButton(doc, `Select block ${blockId}`, () => {
          if (!listeners.signal.aborted && issues.contains(item)) onSelectBlock(blockId);
        });
        button.setDisabled(false);
        item.append(button.host);
      }
      return item;
    }));
  }

  function destroy() {
    if (listeners.signal.aborted) return;
    listeners.abort();
    select.api?.close();
    element.remove();
    issues.replaceChildren();
    preset = {};
    matrix = buildStageMatrix();
  }

  sync();
  return { element, sync, destroy };
}
