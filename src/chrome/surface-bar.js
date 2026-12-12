import { planPreviewStage, planSurfaceSwitch } from '../core/surface-switcher.js';
import { isRecord } from '../model/binding.js';
import { TASTE_PRESETS } from '../ops/taste-presets.js';
import { blockNames } from './block-name.js';

/** @typedef {import('../core/surface-switcher.js').Surface} Surface */
/** @typedef {import('../core/surface-switcher.js').Stage} Stage */
/** @typedef {import('../core/surface-switcher.js').PreviewInputs<unknown>} PreviewInputs */
/** @typedef {import('../ops/taste-presets.js').PresetName} Preset */
/** @typedef {HTMLElement & { value?: string | null }} ValuePart */
/** @typedef {ValuePart & { items: { value: string, label: string }[], close?: () => void }} SelectPart */

const LABELS = /** @satisfies {Record<Surface, string>} */ ({ web: 'Web', email: 'Email', tui: 'Terminal' });
const SURFACES = /** @type {Surface[]} */ (Object.keys(LABELS));
const EMPTY_CHECKPOINT = { blocks: [] };
/** What the author is looking at, in the status beside the switch. */
const SHOWN = /** @satisfies {Record<Surface, string>} */ ({
  web: 'the Web page', email: 'the email', tui: 'the Terminal view',
});
const FALLBACK = {
  'missing-taste': 'No styled layout is ready.',
  'stale-revision': 'The styled layout is out of date.',
  'wrong-surface': 'The styled layout belongs to another preview.',
  'rejected-taste': 'The styled layout did not pass review.',
};

// BarkUI binds its combobox behavior to the native button in this slot.
const PRESET_MARKUP = `
<ui-select data-slot="select" aria-label="Style preset">
  <ui-select-trigger>
    <button data-slot="select-trigger" type="button" aria-label="Style preset">
      <ui-select-value></ui-select-value>
    </button>
  </ui-select-trigger>
</ui-select>`;

/** @param {unknown} value @returns {value is Surface} */
function isSurface(value) {
  return typeof value === 'string' && Object.hasOwn(LABELS, value);
}

/** @param {unknown} value */
function surfaceId(value) {
  return value === 'mail' ? 'email' : isSurface(value) ? value : undefined;
}

/** @param {unknown} value @returns {value is Preset} */
function isPreset(value) {
  return typeof value === 'string' && Object.hasOwn(TASTE_PRESETS, value);
}

/** @param {unknown} value */
function hasBlocks(value) {
  return isRecord(value) && (Array.isArray(value.blocks) || Array.isArray(value.sections));
}

/** @param {Record<string, unknown>} block @param {string} [defaultType] */
function hasIdentity(block, defaultType) {
  const { id, type = defaultType } = block;
  return typeof id === 'string' && id.length > 0 && typeof type === 'string' && type.length > 0;
}

/** @param {Record<string, unknown>} value @param {boolean} [canonical] @returns {Record<string, unknown>} */
function sanitizeTree(value, canonical = false) {
  const { blocks, sections } = value;
  const tree = { ...value };
  // Shell warnings require canonical block identities. Preview reading order accepts anonymous containers.
  if (Array.isArray(sections)) {
    tree.sections = sections.filter(isRecord).filter((section) => canonical
      ? Array.isArray(section.blocks) && hasIdentity(section, 'section')
      : hasBlocks(section)).map((section) => sanitizeTree(section, canonical));
  }
  if (Array.isArray(blocks)) {
    tree.blocks = blocks.filter(isRecord).filter((block) => !canonical || hasIdentity(block))
      .map((block) => sanitizeTree(block, canonical));
  } else if (canonical && (value.type === 'section' || Object.hasOwn(value, 'blocks'))) {
    tree.blocks = [];
  }
  return tree;
}

/** @param {unknown} ir */
function sanitizePreviewTree(ir) {
  if (!isRecord(ir)) return EMPTY_CHECKPOINT;
  if (hasBlocks(ir)) return sanitizeTree(ir);
  if (Array.isArray(ir.chunks)) {
    const chunks = ir.chunks.filter(isRecord).flatMap(({ nodes, ...chunk }) => {
      if (!Array.isArray(nodes)) return [];
      const complete = nodes.filter(isRecord).flatMap((node) => {
        if (!isRecord(node.content) || !Array.isArray(node.boundFields)) return [];
        const boundFields = node.boundFields.filter((ref) => isRecord(ref) && isRecord(ref.field));
        return [{ ...node, boundFields }];
      });
      return [{ ...chunk, nodes: complete }];
    });
    return { ...ir, chunks };
  }
  if (Array.isArray(ir.nodes)) {
    return { ...ir, nodes: ir.nodes.filter(isRecord).filter(({ block }) => isRecord(block)) };
  }
  return EMPTY_CHECKPOINT;
}

/** @param {Partial<PreviewInputs>} preview @returns {PreviewInputs} */
function sanitizePreview({ sourceRev = '', checkpoint, taste }) {
  return {
    sourceRev,
    checkpoint: sanitizePreviewTree(checkpoint),
    taste: taste && {
      ...taste,
      checkpoint: sanitizePreviewTree(taste.checkpoint),
      entries: taste.entries.map((entry) => entry.kind === 'iteration'
        ? { ...entry, candidate: sanitizePreviewTree(entry.candidate) }
        : entry),
    },
  };
}

/** @param {unknown} source @param {Surface} from @param {Surface} surface @param {Stage} stage
 * @param {Partial<PreviewInputs>} [preview]
 */
function previewStatus(source, from, surface, stage, preview) {
  // The source tree is enough to assess shell restrictions when the host has supplied no rendered checkpoint.
  const tree = isRecord(source) ? sanitizeTree(source, true) : null;
  const inputs = preview ? sanitizePreview(preview) : { sourceRev: '', checkpoint: tree ?? EMPTY_CHECKPOINT };
  let plan;
  if (tree) {
    try {
      plan = planSurfaceSwitch(tree, { surface: from }, { surface, stage }, inputs);
    } catch (error) {
      // A partially loaded tree can still report the preview stage.
      if (!(error instanceof TypeError)) throw error;
    }
  }
  const shown = plan?.preview ?? planPreviewStage(surface, stage, inputs);
  const showing = `Showing ${SHOWN[surface]}${shown.stage === 2 ? ' with its style preset' : ''}.`;
  const warnings = plan?.warnings ?? [];
  const blocks = warnings.flatMap((warning) => 'blockKind' in warning && warning.code === 'block-kind-unavailable'
    ? [{ id: warning.path, type: warning.blockKind }] : []);
  const names = [...blockNames(blocks, (block) => isRecord(block) && block.id).values()];
  const fields = warnings.some(({ code }) => code === 'binding-read-only');
  return [showing, shown.reason && FALLBACK[shown.reason], names.length && `Read-only here: ${names.join(', ')}.`,
    fields && 'Some field bindings are read-only here.']
    .filter(Boolean).join(' ');
}

/** @param {ValuePart} control @param {string} value @param {HTMLElement} [item] */
function syncValue(control, value, item) {
  const changed = control.getAttribute('value') !== value;
  if (!changed && (!('value' in control) || control.value === value)) return;
  // BarkUI ignores value writes while the control or destination item is disabled.
  control.removeAttribute('disabled');
  item?.removeAttribute('disabled');
  if (changed) control.setAttribute('value', value);
  if ('value' in control && control.value !== value) control.value = value;
}

/** @param {Document} doc */
function presetSelect(doc) {
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const markup = new Parser().parseFromString(PRESET_MARKUP, 'text/html');
  const select = /** @type {SelectPart} */ (doc.importNode(markup.body.firstElementChild, true));
  select.items = Object.keys(TASTE_PRESETS).map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
  return select;
}

/** @typedef {{ doc?: unknown, section?: unknown, surface?: Surface | 'mail', preset?: Preset, stage?: Stage,
 *   availableSurfaces?: readonly string[], readOnly?: boolean, preview?: Partial<PreviewInputs> }} BarState */

/**
 * Build a controlled surface bar. The host applies requests and confirms the active preview through sync.
 * Pass the planner's checkpoint, revision and optional review journal in `preview` when available.
 * `presets: false` leaves out the style preset select; `controls` names the region each surface item controls.
 * @param {Document} doc
 * @param {{ onSurfaceChange?: (surface: Surface) => void, onPresetChange?: (preset: Preset) => void,
 *   presets?: boolean, controls?: Partial<Record<Surface, string>> }} options
 */
export function createSurfaceBar(doc, { onSurfaceChange, onPresetChange, presets = true, controls = {} } = {}) {
  const bar = doc.createElement('div');
  bar.dataset.slot = 'agility-surface-bar';

  const control = /** @type {ValuePart} */ (doc.createElement('ui-segmented-control'));
  control.dataset.slot = 'segmented-control';
  control.setAttribute('aria-label', 'Preview surface');
  const indicator = doc.createElement('ui-segmented-control-indicator');
  indicator.dataset.slot = 'segmented-control-indicator';
  control.append(indicator);
  const items = new Map(SURFACES.map((value) => {
    const item = doc.createElement('ui-segmented-control-item');
    item.dataset.slot = 'segmented-control-item';
    item.setAttribute('value', value);
    item.textContent = LABELS[value];
    if (controls[value]) item.setAttribute('aria-controls', controls[value]);
    control.append(item);
    return [value, item];
  }));

  const select = presets ? presetSelect(doc) : undefined;
  const status = doc.createElement('p');
  status.dataset.slot = 'agility-surface-status';
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  bar.append(...[control, select, status].filter(Boolean));

  /** @type {Surface} */ let activeSurface = 'web';
  /** @type {Preset} */ let activePreset = 'editorial';
  /** @type {Set<Surface>} */ let available = new Set();
  let revision = 0;

  /** @param {ValuePart} part @param {(value: string) => void} request */
  function onValueChange(part, request) {
    part.addEventListener('valuechange', (event) => {
      if (event.target !== part || part.hasAttribute('disabled')) return;
      const value = /** @type {CustomEvent} */ (event).detail?.value;
      if (typeof value !== 'string') return;
      const atEvent = revision;
      // BarkUI emits before committing, so a synchronous host sync would race the pending write.
      queueMicrotask(() => {
        if (atEvent !== revision || event.defaultPrevented || part.hasAttribute('disabled')) return;
        if (!('value' in part) || part.value === value) request(value);
      });
    });
  }

  onValueChange(control, (value) => {
    if (isSurface(value) && value !== activeSurface && available.has(value)) onSurfaceChange?.(value);
  });
  if (select) {
    onValueChange(select, (value) => {
      if (isPreset(value) && value !== activePreset) onPresetChange?.(value);
    });
  }

  /** @param {BarState | null} [state] */
  function sync(state) {
    const { doc: modelDoc, section, surface, preset, stage, availableSurfaces, readOnly, preview } = state ?? {};
    revision++;
    available = new Set(Array.isArray(availableSurfaces)
      ? availableSurfaces.map(surfaceId).filter(isSurface)
      : SURFACES);
    const from = activeSurface;
    activeSurface = surfaceId(surface) ?? SURFACES.find((value) => available.has(value)) ?? 'web';
    activePreset = isPreset(preset) ? preset : 'editorial';
    const surfaceAvailable = available.has(activeSurface);
    const presetDisabled = Boolean(readOnly) || !surfaceAvailable;

    syncValue(control, activeSurface, items.get(activeSurface));
    for (const [value, item] of items) item.toggleAttribute('disabled', !available.has(value));
    control.toggleAttribute('disabled', Boolean(readOnly) || available.size === 0);
    if (select) {
      if (presetDisabled) select.close?.();
      syncValue(select, activePreset);
      select.toggleAttribute('disabled', presetDisabled);
    }

    const source = hasBlocks(modelDoc) ? modelDoc : hasBlocks(section) ? section : null;
    const message = !available.size ? 'No preview surfaces are available.'
      : !surfaceAvailable ? `${LABELS[activeSurface]} preview is unavailable.`
      : previewStatus(source, from, activeSurface, stage === 2 ? 2 : 1, preview);
    if (status.textContent !== message) status.textContent = message;
  }

  sync();
  return { bar, sync };
}
