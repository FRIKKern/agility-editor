import { blockLabel } from '../canvas/grid.js';
import { planReplaceAll, searchBlocks } from '../core/doc-search.js';
import { OpRefused } from '../ops/place.js';
import { createChromeButton } from './button.js';

const MARKUP = `
<section data-slot="agility-find-replace" aria-label="Find and replace">
  <ui-field data-slot="field">
    <ui-field-label data-slot="field-label">Find</ui-field-label>
    <ui-input data-slot="input" aria-label="Find">
      <input data-slot="input" name="find" aria-label="Find">
    </ui-input>
  </ui-field>
  <ui-field data-slot="field">
    <ui-field-label data-slot="field-label">Replace with</ui-field-label>
    <ui-input data-slot="input" aria-label="Replace with">
      <input data-slot="input" name="replace" aria-label="Replace with">
    </ui-input>
  </ui-field>
  <p aria-live="polite" aria-atomic="true"></p>
  <ul aria-label="Matching blocks"></ul>
</section>`;

/** @typedef {import('../core/doc-search.js').SearchDoc} SearchDoc */
/** @typedef {import('../core/doc-search.js').Patch & { section?: string }} PatchOp */
/** @typedef {import('../core/doc-search.js').BlockTree} BlockTree */
/** @typedef {{ id: string, label: string }} Result */
/** @typedef {{ sectionId: string | undefined, rev: string | undefined }} ReplaceFence */

/** @param {BlockTree} tree @param {Set<string>} ids @returns {Generator<Result>} */
function* matchingBlocks(tree, ids) {
  for (const block of tree.blocks) {
    if (ids.delete(block.id)) yield { id: block.id, label: `Select ${blockLabel(block)}` };
    if (Array.isArray(block.blocks)) yield* matchingBlocks({ blocks: block.blocks }, ids);
  }
}

/**
 * Consumers should compare the fence with the current editor state before applying the batch.
 * @param {Document} doc
 * @param {{ onSelectBlock?: (blockId: string) => void, onOps?: (ops: PatchOp[], fence: ReplaceFence) => void }} options
 */
export function createFindReplacePanel(doc, { onSelectBlock, onOps } = {}) {
  const parsed = new DOMParser().parseFromString(MARKUP, 'text/html');
  const panel = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const [find, replacement] = panel.querySelectorAll('input');
  const status = panel.querySelector('[aria-live]');
  const results = panel.querySelector('ul');

  /** @type {SearchDoc} */ let source = { blocks: [] };
  /** @type {BlockTree} */ let tree = source;
  /** @type {ReplaceFence} */ let fence = { sectionId: undefined, rev: undefined };
  /** @type {Set<string>} */ let selected = new Set();
  /** @type {(Result & { item: HTMLLIElement, slot: HTMLElement })[]} */ let rows = [];
  let locked = false;
  let count = 0;

  const replace = createChromeButton(doc, 'Replace all', () => {
    const plannedFor = fence;
    const ops = refreshReplace();
    if (ops.length && plannedFor === fence) onOps?.(ops, { ...plannedFor });
  });
  status.before(replace.host);

  function refreshReplace() {
    const plannedFor = fence;
    const { sectionId } = plannedFor;
    const query = find.value;
    let message = !query ? 'Enter text to find.' : count === 0 ? 'No matches.'
      : count === 1 ? '1 match.' : `${count} matches.`;
    const unavailable = count === 1 ? ' This match cannot be replaced.' : ' These matches cannot be replaced.';
    /** @type {PatchOp[]} */ let ops = [];
    if (locked && count) {
      message += ' Replacing is unavailable in read-only mode.';
    } else if (query && count && tree.id !== undefined && tree.id !== sectionId) {
      message += unavailable;
    } else if (query && count) {
      try {
        const plan = planReplaceAll(source, query, replacement.value);
        if (!plan.ok || plan.skippedReadonly.length) message += ' Read-only fields cannot be replaced.';
        if (plan.ok) {
          ops = plan.batch.ops.filter((op) => op.op === 'patch-block')
            .map((op) => sectionId === undefined ? op : { ...op, section: sectionId });
          if (ops.length < plan.batch.ops.length) message += ' Bound fields cannot be replaced here.';
        }
      } catch (error) {
        if (!(error instanceof OpRefused)) throw error;
        message += unavailable;
      }
    }
    if (plannedFor !== fence) return [];
    if (status.textContent !== message) status.textContent = message;
    replace.setDisabled(ops.length === 0);
    return ops;
  }

  function refreshMatches() {
    const matches = searchBlocks(source, find.value);
    count = matches.length;
    const ids = new Set(matches.map(({ blockId }) => blockId));
    const next = ids.size ? [...matchingBlocks(tree, ids)] : [];
    if (next.length !== rows.length || next.some(({ id, label }, i) => id !== rows[i].id || label !== rows[i].label)) {
      rows = next.map(({ id, label }) => {
        const item = doc.createElement('li');
        const action = createChromeButton(doc, label, () => onSelectBlock?.(id));
        action.setDisabled(false);
        item.append(action.host);
        return { id, label, item, slot: action.slot };
      });
      results.replaceChildren(...rows.map(({ item }) => item));
    }
    for (const { id, item, slot } of rows) {
      item.toggleAttribute('data-selected', selected.has(id));
      if (selected.size === 1 && selected.has(id)) slot.setAttribute('aria-current', 'true');
      else slot.removeAttribute('aria-current');
    }
    refreshReplace();
  }

  /** @param {{ doc?: SearchDoc | null, section?: BlockTree | null, selectedIds?: Iterable<string>,
   *   readOnly?: boolean, rev?: string }} state */
  function sync({ doc: modelDoc, section, selectedIds, readOnly = false, rev }) {
    source = modelDoc ?? section ?? { blocks: [] };
    tree = 'section' in source ? source.section : source;
    const sourceRev = source._rev ?? ('section' in source ? source.doc._rev : undefined);
    fence = {
      sectionId: section?.id ?? tree.id,
      rev: rev ?? (typeof sourceRev === 'string' ? sourceRev : section?._rev ?? tree._rev),
    };
    selected = new Set(selectedIds);
    locked = readOnly;
    replacement.disabled = locked;
    refreshMatches();
  }

  find.addEventListener('input', refreshMatches);
  replacement.addEventListener('input', refreshReplace);
  refreshReplace();

  return { panel, sync };
}
