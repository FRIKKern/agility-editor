import { planRelationRepair } from '../ops/relations.js';
import { planBulkAlign } from '../ops/selection-ops.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {Parameters<typeof planBulkAlign>[3]} Edge */
/**
 * @typedef {{ section: Section | null, frame: string, selected?: readonly string[], readOnly?: boolean,
 *   derived?: Record<string, Place> }} AlignState
 */

/** @type {Record<Edge, string>} */
const LABELS = { left: 'Align left', right: 'Align right', top: 'Align top', bottom: 'Align bottom' };

/**
 * The caller supplies the active section and applies each submitted batch as one history step.
 * For a derived frame, pass the resolved canvas places as `derived`.
 * @param {Document} doc
 * @param {{ onOps: (ops: PlaceOp[]) => void }} options
 */
export function createAlignBar(doc, { onOps }) {
  const bar = doc.createElement('ui-toolbar');
  bar.dataset.slot = 'toolbar';
  bar.setAttribute('aria-label', 'Align and relations');
  const summary = doc.createElement('span');
  summary.dataset.slot = 'agility-align-selection';
  summary.setAttribute('aria-live', 'polite');
  summary.textContent = 'No blocks selected';
  bar.append(summary);

  /** @param {string} label */
  function addAction(label) {
    /** @type {PlaceOp[]} */ let ops = [];
    const button = createChromeButton(doc, label, () => {
      if (ops.length) onOps(structuredClone(ops));
    });
    bar.append(button.host);
    return (/** @type {PlaceOp[]} */ next) => {
      ops = next;
      button.setDisabled(ops.length === 0);
    };
  }

  const edges = /** @type {Edge[]} */ (Object.keys(LABELS));
  const align = edges.map((edge) => ({ edge, update: addAction(LABELS[edge]) }));
  const repair = addAction('Repair relations');

  /** @param {AlignState} state */
  function sync({ section, frame, selected = [], readOnly = false, derived }) {
    const count = selected.length;
    const message = count ? `${count} ${count === 1 ? 'block' : 'blocks'} selected` : 'No blocks selected';
    if (summary.textContent !== message) summary.textContent = message;

    const editable = section && !readOnly;
    for (const { edge, update } of align) {
      update(editable && count >= 2 ? planBulkAlign(section, frame, selected, edge, { derived }) : []);
    }
    repair(editable ? planRelationRepair(section, frame, { derived }) : []);
  }

  return { bar, sync };
}
