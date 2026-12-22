// The one place that knows whether an open paragraph differs from what the page holds. It compares the words, italic
// and links themselves, so typing, a paste, Cmd/Ctrl+I, a link and undo are all alike, and a refused save still counts.
// The box says it with data-agility-unsaved, "true" or "false" (docs/SDK.md), until it leaves the page.
import { cleanRuns } from '../model/editor-runs.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */

/** @param {HTMLElement} box @param {Run[]} from the paragraph as the page holds it @param {() => Run[][]} read
 * @returns {(address: boolean) => void} says whether an open link field holds an address not yet taken */
export function openChanges(box, from, read) {
  const words = (/** @type {Run[][]} */ rows) => JSON.stringify(rows.map(cleanRuns)), start = words([from]);
  let address = false;
  const mark = () => {
    box.setAttribute('data-agility-unsaved', String(address || words(read()) !== start));
  };
  for (const type of ['input', 'bp-canvas-history', 'bp-canvas-ops']) box.addEventListener(type, mark);
  mark();
  return (open) => { address = open; mark(); };
}
