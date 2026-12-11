// The Web part of the summary beside the surface switch. It follows the Proof: once a check's result lists the
// problems on Web, it counts them in the Proof headline's words; before that it says what the Proof says
// ("Unchecked", "Checking"), so it never counts a problem the Proof doesn't list yet. With no Proof on the page, it
// counts them as each comparison finds them.
import { problemsOnWeb } from './proof-headline.js';

/** @typedef {{ state: string, draw?: () => void }} Follow */
/** What each page's Proof says while it lists no problems on Web ('' once it does), and its summary's redraw. */
/** @type {WeakMap<Document, Follow>} */
const proofs = new WeakMap();

/** @param {Document} doc @returns {Follow} */
function proofOf(doc) {
  const proof = proofs.get(doc) ?? { state: '' };
  proofs.set(doc, proof);
  return proof;
}

/**
 * Tells the summary what the Proof says: its state while it lists no problems on Web, '' once it lists them.
 * @param {Document} doc @param {string} state
 */
export function followProof(doc, state) {
  const proof = proofOf(doc);
  proof.state = state;
  proof.draw?.();
}

/**
 * Puts the Web part at the end of `line`, the summary, and returns how to give it the problems on Web found.
 * @param {HTMLElement} line @returns {(problems: number) => void}
 */
export function webSummary(line) {
  const doc = line.ownerDocument;
  const web = doc.createElement('span');
  web.dataset.surface = 'web';
  // Each part is an inline-block in the page header, so the separator after Web is its own text.
  const after = doc.createTextNode('');
  line.append(web, after);
  const proof = proofOf(doc);
  let problems = 0;
  const draw = () => {
    const text = proof.state || (problems ? problemsOnWeb(problems) : '');
    if (web.textContent !== text) web.textContent = text;
    after.data = text ? ' · ' : '';
  };
  proof.draw = draw;
  draw();
  return (count) => {
    problems = count;
    draw();
  };
}
