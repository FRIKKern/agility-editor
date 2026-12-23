// "Title" and "Start writing", drawn where an author has written nothing yet (../model/new-page.js). They are drawn by
// the style sheet ([data-said] in layout.css) or by the text box itself, and are never text on the page: they can't be
// chosen, copied or read out as somebody's words.
import { sampleOf, TITLE } from '../model/new-page.js';

const MUTED = 'var(--ui-muted-foreground)';

/** @param {HTMLElement} host the block's heading or paragraph @param {string} words */
export function drawSample(host, words) {
  host.dataset.said = words;
  host.style.color = MUTED;
}

/** Takes the word away while a text box stands there. @param {HTMLElement} host */
export function clearSample(host) {
  delete host.dataset.said;
  host.style.color = '';
}

/** After each drawing of `canvas`. An open text box has the word itself, and isn't touched: an element that is taken
 * out and put back loses the cursor. @param {HTMLElement} canvas
 * @param {import('../model/types.js').Section | null | undefined} section */
export function drawSamples(canvas, section) {
  const nodes = /** @type {NodeListOf<HTMLElement>} */ (canvas.querySelectorAll('[data-slot="agility-block"]'));
  for (const node of nodes) {
    const words = sampleOf(section, node.dataset.blockId), host = /** @type {HTMLElement} */ (node.firstElementChild);
    if (!words || !host || node.dataset.sample) continue;
    node.dataset.sample = words === TITLE ? 'title' : 'text';
    node.setAttribute('aria-label', `${words}, empty`);
    if (host.querySelector('textarea')) continue;
    host.textContent = ''; // a block without the field at all is drawn as its type
    drawSample(host, words);
  }
}

/** The word in an open text box, for as long as it has no letters. The cursor keeps the page's own ink.
 * @param {HTMLTextAreaElement} box @param {string} words */
export function sampleBox(box, words) {
  const ink = () => box.style.setProperty('-webkit-text-fill-color', box.value ? '' : MUTED);
  box.placeholder = words;
  box.addEventListener('input', ink);
  ink();
}
