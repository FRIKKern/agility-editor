/** Words with their marks, as the page and an open text draw them. Only these elements are ever made, and the words are
 * put in as text. A link on the canvas goes nowhere.
 * @param {Document} doc @param {import('../model/paragraph-runs.js').Run} run @returns {string | Element} */
export function runNode(doc, { text, bold, italic, href }) {
  /** @type {string | Element} */ let node = text;
  for (const tag of [italic && 'em', bold && 'strong', href && 'a']) {
    if (!tag) continue;
    const around = doc.createElement(tag);
    around.append(node);
    node = around;
  }
  if (href && typeof node !== 'string') {
    node.setAttribute('href', href);
    node.addEventListener('click', event => event.preventDefault());
  }
  return node;
}
