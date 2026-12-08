import { buildStageMatrix, planStageRollback } from '../core/stage-matrix.js';
import { evaluateTasteComparison } from '../core/taste-compare.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId } from '../model/surface-id.js';
import { TASTE_PRESETS, applyTastePreset } from '../ops/taste-presets.js';
import { createChromeButton } from './button.js';

const SURFACES = { web: 'Web', email: 'Email', tui: 'Terminal' };
const KIN = { __proto__: null, sheet: 'Email sheet', wide: 'Wide terminal', compact: 'Compact preview' };
const VERDICTS = {
  __proto__: null,
  'use-stage-2': 'Preview ready',
  'refine-stage-2': 'Needs refinement',
  'rollback-to-stage-1': 'Return to saved baseline',
};
const ISSUE_LABELS = {
  __proto__: null,
  'flourish-obscures-content': 'Decorative detail covers content',
  'bound-flourish': 'Decorative detail cannot be bound',
  'invalid-flourish': 'Decorative detail could not be read',
  'changed-order': 'Reading order changed',
  'invalid-block-id': 'Missing block identifier',
  'invalid-content-box': 'Unreadable content bounds',
  'incomplete-snapshot': 'Preview capture incomplete',
};
const READ_ONLY = 'Read-only mode. Layout presets, promotion, and rollback are unavailable.';
const PROMOTION_BLOCKED = 'All three surfaces need a saved baseline and passing checks before promotion.';
const CHECKPOINT_REQUIRED = 'A saved baseline is required to apply a layout preset.';
const title = (value) => value.replaceAll('-', ' ').replace(/^./, (letter) => letter.toUpperCase());
const presetItems = Object.keys(TASTE_PRESETS).map((value) => ({ value, label: title(value) }));
const surfaceRows = Object.entries(SURFACES).map(([id, name]) => `
  <tr data-surface=${id}><th scope=row>${name}</th><td></td><td></td><td></td><td></td></tr>`).join('');

const MARKUP = `
<section data-slot="agility-taste-panel" aria-label="Layout preview and readiness">
  <ui-field data-slot=field>
    <ui-field-label data-slot=field-label>Layout preset</ui-field-label>
    <ui-select data-slot=select aria-label="Layout preset" disabled>
      <ui-select-trigger>
        <button type="button" data-slot="select-trigger" aria-label="Layout preset">
          <ui-select-value placeholder="Choose a preset"></ui-select-value>
        </button>
      </ui-select-trigger>
    </ui-select>
    <ui-field-description data-slot="field-description"></ui-field-description>
  </ui-field>
  <p data-slot="agility-readiness-summary"></p>
  <p data-slot="agility-taste-status" role="status" aria-live="polite"></p>
  <table aria-label="Surface readiness">
    <thead><tr>${['Surface', 'Parity', 'Accessibility', 'Bindings', 'Actions']
      .map((label) => `<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${surfaceRows}</tbody>
  </table>
  <section aria-label="Layout comparison">
    <h2>Layout comparison</h2>
    <p data-slot="agility-taste-verdict"></p>
    <ul aria-label="Comparison issues" hidden></ul>
  </section>
</section>`;

/** @typedef {keyof typeof SURFACES} Surface */
/** @typedef {ReturnType<typeof evaluateTasteComparison>} Comparison */
/** @typedef {Partial<Parameters<typeof evaluateTasteComparison>[0]>} Captures */
/** @typedef {HTMLElement & {items: typeof presetItems, value: string | null, api?: {close(): void}}} PresetSelect */
/** @typedef {{
 *   surface?: Surface | 'mail', preset?: string | null, checkpoint?: unknown,
 *   evidence?: unknown, web?: Captures, projections?: Captures, comparison?: Comparison,
 *   section?: { blocks?: readonly { id?: string, label?: string }[] }, readOnly?: boolean
 * }} State */

const textOf = (value) => typeof value === 'string' ? value.trim() : '';
/** @template T @param {readonly T[]} [items] */
const list = (items) => Array.isArray(items) ? items : [];
const captures = (value) => ({ sheet: value?.sheet, wide: value?.wide, compact: value?.compact });

/** @param {Comparison} comparison @param {Map<string, string>} labels */
function findingsFor(comparison, labels) {
  const findings = [];
  for (const pair of list(comparison?.comparisons)) {
    if (!pair) continue;
    const prefix = KIN[pair.kin] ? `${KIN[pair.kin]} · ` : '';
    /** @param {string} text @param {string} [blockId] */
    function add(text, blockId) {
      const label = labels.get(blockId);
      findings.push({ text: prefix + text, label, blockId: label === undefined ? undefined : blockId });
    }
    for (const issue of list(pair.issues)) {
      if (!issue) continue;
      const { code, side, blockId, field } = issue;
      const name = ISSUE_LABELS[code] ?? (title(textOf(code)) || 'Needs review');
      const context = [side === 'web' ? 'Web' : side === 'projection' ? 'Preview' : '',
        textOf(blockId), textOf(field)].filter(Boolean).join(' · ');
      add(context ? `${name} (${context})` : name, blockId);
    }
    if (pair.decision !== 'refine-stage-2') continue;
    if (pair.aspect?.preserved === false) add('Aspect ratio changed');
    if (pair.focalHierarchy?.preserved === false) add('Visual hierarchy changed');
    if (pair.whitespaceRhythm?.preserved === false) add('Spacing rhythm changed');
    for (const flourish of list(pair.flourishes)) {
      if (flourish?.decision === 'omit-cleanly' && flourish.reason !== 'removed') {
        add('Decorative detail needs adaptation');
      }
    }
  }
  return findings;
}

function syncButton(button, reason, enabledTitle) {
  button.setDisabled(!!reason);
  button.slot.title = reason || enabledTitle;
}

/** @param {Document} doc @param {{
 *   onApplyPreset?(result: ReturnType<typeof applyTastePreset>): void,
 *   onPromote?(surface: Surface): void,
 *   onRollback?(surface: Surface, plan: ReturnType<typeof planStageRollback>): void,
 *   onSelectBlock?(blockId: string): void
 * }} [options] */
export function createTastePanel(doc, { onApplyPreset, onPromote, onRollback, onSelectBlock } = {}) {
  const parser = new (doc.defaultView?.DOMParser ?? DOMParser)();
  const { body } = parser.parseFromString(MARKUP, 'text/html');
  const element = /** @type {HTMLElement} */ (doc.importNode(body.firstElementChild, true));
  const select = /** @type {PresetSelect} */ (element.querySelector('ui-select'));
  const trigger = select.querySelector('button');
  const description = element.querySelector('ui-field-description');
  const [summary, status, verdict] = element.querySelectorAll('p');
  const issues = element.querySelector('ul');
  const listeners = new AbortController();
  let matrix;
  let lock = '';
  let rendered = '';
  let preset;
  const isMounted = (node) => !listeners.signal.aborted && element.isConnected && element.contains(node);
  function addButton(parent, text, label, onPress) {
    const control = createChromeButton(doc, text, () => {
      if (isMounted(parent) && parent.contains(host) && host.contains(slot)) onPress();
    });
    const { host, slot } = control;
    for (const node of [host, slot]) node.setAttribute('aria-label', label);
    slot.title = label;
    parent.append(host);
    return control;
  }
  const rows = Array.from(element.querySelector('tbody').rows, (row) => {
    const surface = /** @type {Surface} */ (row.dataset.surface);
    const name = SURFACES[surface];
    const [, ...cells] = row.cells;
    const actions = cells.pop();
    const promote = addButton(actions, 'Promote', `Promote ${name}`, () => {
      if (lock || !onPromote || !matrix.ready) return;
      status.textContent = `Promotion requested for ${name}.`;
      onPromote(surface);
    });
    const rollbackLabel = `Roll back ${name} to saved baseline`;
    const rollback = addButton(actions, 'Roll back', rollbackLabel, () => {
      if (lock || !onRollback) return;
      const plan = planStageRollback(matrix, surface);
      if (!plan.ok) return;
      status.textContent = `Rollback requested for ${name}.`;
      onRollback(surface, plan);
    });
    return (blocked) => {
      const { checkpoint, checks } = matrix.surfaces[surface];
      Object.values(checks).forEach((passed, i) => {
        cells[i].textContent = passed ? 'Passed' : 'Blocked';
      });
      syncButton(promote, blocked || (onPromote ? '' : 'Promotion is unavailable.'), `Promote ${name} preview`);
      syncButton(rollback, lock || (!checkpoint ? `No saved baseline is available for ${name}.`
        : onRollback ? '' : 'Rollback is unavailable.'), rollbackLabel);
    };
  });

  function syncSelect(close = false) {
    const { reason, value, surface } = preset;
    if (close || reason) select.api?.close();
    if (select.value !== value) {
      // BarkUI ignores value changes while the select is disabled.
      select.removeAttribute('disabled');
      select.value = value;
    }
    select.toggleAttribute('disabled', !!reason);
    trigger.title = reason;
    description.textContent = reason || `Applies to ${SURFACES[surface]}.`;
  }

  select.items = presetItems;
  select.addEventListener('valuechange', () => {
    if (!isMounted(select) || preset.reason) return;
    const request = preset;
    // Read the committed value after BarkUI's cancellable change event.
    queueMicrotask(() => {
      if (request !== preset || !isMounted(select)) return;
      const value = select.value;
      if (value === preset.value || typeof value !== 'string') return;
      let result;
      try {
        result = applyTastePreset(preset.checkpoint, value, preset.surface);
      } catch {
        syncSelect();
        status.textContent = CHECKPOINT_REQUIRED;
        return;
      }
      if (request !== preset || !isMounted(select)) return;
      preset.value = value;
      status.textContent = `${title(value)} preset prepared for ${SURFACES[preset.surface]}.`;
      onApplyPreset(result);
    });
  }, { signal: listeners.signal });

  /** @param {State | null} [state] */
  function sync(state) {
    if (listeners.signal.aborted) return;
    const { checkpoint, evidence, section, comparison, web, projections, surface = 'web' } = state ?? {};
    lock = state?.readOnly ? READ_ONLY : '';
    matrix = buildStageMatrix(evidence);
    const id = isTier1Surface(surface) ? normalizeSurfaceId(surface) : undefined;
    const name = state?.preset;
    const value = id && typeof name === 'string' && Object.hasOwn(TASTE_PRESETS, name) ? name : null;
    const close = preset?.surface !== id || preset?.checkpoint !== checkpoint;
    const reason = lock || (!onApplyPreset ? 'Preset changes are unavailable.'
      : !id ? 'Select Web, Email, or Terminal to choose a layout preset.'
      : !isDataRecord(checkpoint) || !Object.keys(checkpoint).length ? CHECKPOINT_REQUIRED : '');
    preset = { surface: id, checkpoint, value, reason };
    syncSelect(close);

    const blocked = lock || (matrix.ready ? '' : PROMOTION_BLOCKED);
    summary.textContent = blocked || 'All surfaces are ready for promotion.';
    for (const syncRow of rows) syncRow(blocked);

    const result = comparison ?? (web || projections ? evaluateTasteComparison(captures(web), captures(projections))
      : null);
    verdict.textContent = VERDICTS[result?.decision] ?? 'No layout comparison available yet.';
    const labels = new Map();
    for (const block of onSelectBlock ? list(section?.blocks) : []) {
      if (textOf(block?.id)) labels.set(block.id, textOf(block.label));
    }
    const findings = findingsFor(result, labels);
    const next = JSON.stringify(findings);
    if (next === rendered) return;
    rendered = next;
    issues.hidden = findings.length === 0;
    issues.replaceChildren(...findings.map(({ text, blockId, label }) => {
      const item = doc.createElement('li');
      const span = doc.createElement('span');
      span.append(text);
      item.append(span);
      if (label === undefined) return item;
      item.append(' ');
      addButton(item, 'Select block', label ? `Select ${label}` : `Select block ${blockId}`, () => {
        if (isMounted(issues) && issues.contains(item)) onSelectBlock(blockId);
      }).setDisabled(false);
      return item;
    }));
  }

  function destroy() {
    if (listeners.signal.aborted) return;
    listeners.abort();
    select.api?.close();
    element.remove();
    issues.replaceChildren();
    preset = null;
    matrix = null;
  }

  sync();
  return { element, sync, destroy };
}
