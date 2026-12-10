// A blocked Web proof's issues, one row each: the plain sentence, then Show when the issue names a block. Show
// selects the block on the Web canvas and lands on the inspector field that fixes it (difference-focus.js);
// an issue with no fixing field leaves focus on the block.
import { typeName } from '../model/block-type-name.js';
import { focusDifference } from './difference-focus.js';
import { createShowButton } from './show-label.js';

/** @typedef {import('../core/proof-issues.js').ProofIssue} ProofIssue */

/**
 * @param {HTMLElement | null} list the issue list in the Proof panel
 * @param {{ focusBlock: (id: string) => boolean }} editor
 * @param {Element | null} inspector
 */
export function createProofIssueRows(list, editor, inspector) {
  return {
    clear() { if (list) list.textContent = ''; },
    /** @param {readonly ProofIssue[]} issues */
    show(issues) {
      if (!list) return;
      const doc = list.ownerDocument;
      list.replaceChildren(...issues.map(({ text, blockId, fix, name, type }) => {
        const row = doc.createElement('li');
        row.append(text);
        if (blockId === undefined) return row;
        const button = createShowButton(doc, name || typeName(type), () => {
          if (!button.host.isConnected || !editor.focusBlock(blockId)) return;
          if (fix) focusDifference(inspector, { message: text, blockId, fix }, () => {});
        });
        button.setDisabled(false);
        row.append(' ', button.host);
        return row;
      }));
    },
  };
}
