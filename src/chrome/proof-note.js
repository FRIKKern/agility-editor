// The note under a clean Proof headline: a paragraph for each line of `proofNoteText`, and Show after each problem on
// Web that names a block, which leads to the field that fixes it. Back to Proof returns to that Show, or to the Proof.
// The Show buttons are one Tab stop; the arrow keys move between them (proof-note-roving.js).
import { roveShows } from './proof-note-roving.js';
import { backToProof, createShowButton } from './show-label.js';

/** Which of the note's lines get Show, and where each leads. */
export { proofNoteShows } from './proof-note-shows.js';

/** Shows a block on the Web canvas at the field that fixes it; Back to Proof runs `onBack`. `fieldIndex`: which of the
 * fields with that name, for a list's items. */
/** @typedef {(id: string, onBack: () => void, fix?: string, fieldIndex?: number) => unknown} ShowProblem */
/** @typedef {{ message: string, blockId: string, fix?: string, fieldIndex?: number }} WebProblem */

/** @type {WeakMap<Element, { key: string, buttons: readonly WebProblem[] }>} what each note was last written with */
const written = new WeakMap();

/**
 * Writes the note. It is rewritten only when its words or its Show buttons change, so a comparison that finds the
 * same keeps the note, and focus on its Show, as they are. A list item can move without changing either, so a Show asks
 * for its place when it is pressed.
 * @param {HTMLElement} note @param {string} text one finding a line
 * @param {readonly WebProblem[]} problems the problems on Web `text` lists, each line as its `message`
 * @param {ReadonlyMap<string, string>} names each block's name, as its Show button says it
 * @param {ShowProblem} [show] without it, no Show
 */
export function writeProofNote(note, text, problems, names, show) {
  const doc = note.ownerDocument;
  const buttons = show ? problems : [];
  const key = JSON.stringify([text, buttons.map(({ blockId, fix }) => [blockId, fix, names.get(blockId)])]);
  const same = written.get(note)?.key === key;
  written.set(note, { key, buttons });
  if (same) return;
  const lines = text ? text.split('\n') : [];
  const left = [...buttons]; // two lines alike each Show their own block
  note.replaceChildren(...lines.flatMap((line, index) => {
    const paragraph = doc.createElement('p');
    paragraph.textContent = line;
    const at = left.findIndex(({ message }) => message === line);
    const [problem] = at < 0 ? [] : left.splice(at, 1);
    if (problem && show) {
      const { blockId, fix } = problem, nth = buttons.indexOf(problem);
      const button = createShowButton(doc, names.get(blockId) || 'Image', () => {
        if (!button.host.isConnected) return;
        show(blockId, () => backToProof(button.slot), fix, written.get(note)?.buttons[nth]?.fieldIndex);
      });
      button.setDisabled(false);
      button.slot.style.scrollMarginBlock = '8px'; // for its ring, at the window's edge
      paragraph.append(' ', button.host);
    }
    return index ? ['\n', paragraph] : [paragraph];
  }));
  if (show) roveShows(note); // its Show buttons are one Tab stop
}
