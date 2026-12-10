import { typeName } from '../model/block-type-name.js';
import { createShowButton } from './show-label.js';

/**
 * @param {HTMLElement | null} list
 * @param {ReturnType<typeof import('../core/proof-issues.js').imageProofIssues>} issues
 * @param {(id: string) => void} show
 */
export function appendProofImageRows(list, issues, show) {
  if (!list || !issues.length) return;
  const doc = list.ownerDocument;
  list.append(...issues.map(({ block, label, message }) => {
    const row = doc.createElement('li');
    const button = createShowButton(doc, label || typeName(block.type), block.type, () => show(block.id));
    button.setDisabled(false);
    row.append(message, ' ', button.host);
    return row;
  }));
}
