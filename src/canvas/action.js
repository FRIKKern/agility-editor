// How Web draws an action or a link on the canvas. The block is read once per call as own data (ownRecord): each
// own enumerable data property described once, no getter, setter or prototype member runs or supplies a value, and
// a hostile or revoked proxy is a block with no fields, so it draws as an empty link and never throws. Every helper
// is then handed that plain record with no prototype, never the stored block, and no iterator or live built-in runs.
import { actionWords } from '../model/block-words.js';
import { boundField } from '../model/bound-display.js';
import { ownRecord } from '../model/own-data.js';
import { actionUrlIssue, safeActionUrl } from '../model/page-url.js';
import { measuredStyle } from './reader-type.js';
import { leadStyle } from './lead.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {Record<string, unknown>} Own */

/** The block's own data, read once. @param {unknown} block @returns {Own} */
const own = (block) => ownRecord(block);

/** A binding with no destination already shows its own placeholder. @param {Own} b */
const waitingForField = (b) => b.href === undefined && boundField(b) !== '';

/** @param {Own} b @param {boolean} waiting */
function hrefOf(b, waiting) {
  const href = safeActionUrl(b.href);
  return b.type === 'action' || waiting ? href : href || '#';
}

/** The destination of a displayed action. @param {Block} block */
export function actionHref(block) {
  const b = own(block);
  return hrefOf(b, waitingForField(b));
}

/** @param {HTMLElement} group @param {Block} block */
export function appendActionHint(group, block) {
  const b = own(block);
  if (b.type !== 'action' || waitingForField(b)) return;
  const issue = actionUrlIssue(b.href);
  if (!issue) return;
  const hint = group.ownerDocument.createElement('small');
  const words = issue === 'missing' ? 'No URL yet' : 'Invalid URL';
  hint.textContent = words;
  hint.style.display = 'block';
  const description = group.getAttribute('aria-description');
  group.setAttribute('aria-description', description ? `${words}. ${description}` : words);
  group.append(hint);
}

/** @param {Event} e */
const stay = (e) => e.preventDefault();

/** @param {Document} doc @param {Block} block @param {string} label */
export function buildAction(doc, block, label) {
  const b = own(block), waiting = waitingForField(b), href = hrefOf(b, waiting);
  const link = href ? doc.createElement('a') : null;
  const showButton = b.type === 'action' && !waiting;
  const node = link ?? doc.createElement(showButton ? 'a' : 'span');
  node.dataset.slot = b.type === 'link' ? 'agility-link' : 'agility-action';
  node.dir = 'auto';
  const words = actionWords({ __proto__: null, text: b.text, label });
  node.textContent = typeof words === 'string' ? words : '';
  const lead = leadStyle(/** @type {Block} */ (/** @type {unknown} */ (b)), !!link);
  if (link) {
    link.href = href;
    link.tabIndex = -1;
    link.draggable = false;
    link.addEventListener('click', stay);
    link.addEventListener('auxclick', stay);
  }
  // The same fit-content box as the reader, including a short or unbound link.
  const style = b.type === 'link'
    ? 'color: inherit; text-decoration: underline; display: block; width: fit-content;' : lead;
  const run = b.type === 'link' ? 'plain' : link || showButton ? 'padded' : 'inline';
  node.style.cssText = measuredStyle(node.textContent, style, run);
  return node;
}
