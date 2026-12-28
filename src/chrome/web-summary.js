// The Web part of the summary beside the surface switch. It follows the Proof: once a check's result lists the
// problems on Web, it counts them in the Proof headline's words, followed by each surface; before that the summary
// shows only what the Proof says ("Not checked yet", "Checking"), as the Proof does, so it never counts what the Proof
// doesn't list yet. The surface parts it hides still describe the switch. With no Proof on the page, it counts the
// problems as each comparison finds them.
import { problemsOnWeb } from './proof-headline.js';

/** @typedef {{ state: string, lead?: string, first?: string, draw?: () => void }} Follow */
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
 * Tells the summary what the Proof says: its state while it lists no problems on Web, '' once it lists them. A
 * blocked result leads with its state word in place of the Web count, as the Proof's headline does, so the summary
 * never reads as fine beside a Proof that says Blocked. What a passing result asks for first stands before the count.
 * @param {Document} doc @param {string} state @param {string} [lead] the listed result's state word, if it blocks
 * @param {string} [first] what a passing result asks for before publishing
 */
export function followProof(doc, state, lead = '', first = '') {
  const proof = proofOf(doc);
  proof.state = state;
  proof.lead = lead;
  proof.first = first;
  proof.draw?.();
}

/**
 * Puts the Web part at the end of `line`, the summary, and returns how to give it the problems on Web found. The
 * parts appended after it (each surface and its separator) show only once the Proof lists its result.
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
  /** Each separator's own text, kept while it is hidden. @type {WeakMap<Node, string>} */
  const separators = new WeakMap();
  let problems = 0;
  const draw = () => {
    const text = proof.state || proof.lead
      || [proof.first, problems && problemsOnWeb(problems)].filter(Boolean).join(' · ');
    if (web.textContent !== text) web.textContent = text;
    after.data = text && !proof.state ? ' · ' : '';
    for (let node = after.nextSibling; node; node = node.nextSibling) {
      if (node.nodeType === node.ELEMENT_NODE) {
        // Inline, over the header's inline-block parts.
        /** @type {HTMLElement} */ (node).style.display = proof.state ? 'none' : '';
      } else if (node.nodeType === node.TEXT_NODE) {
        if (!separators.has(node)) separators.set(node, node.textContent ?? '');
        node.textContent = proof.state ? '' : separators.get(node) ?? '';
      }
    }
  };
  proof.draw = draw;
  draw();
  return (count) => {
    problems = count;
    draw();
  };
}
