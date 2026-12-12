import { actionWords } from '../model/block-words.js';
import { boundField } from '../model/bound-display.js';
import { actionUrlIssue, safeActionUrl } from '../model/page-url.js';
import { leadStyle } from './lead.js';

/** @typedef {import('../model/types.js').Block} Block */

/** A binding with no destination already shows its own placeholder. @param {Block} block */
const waitingForField = (block) => block.href === undefined && boundField(block);

/** The destination of a displayed action. @param {Block} block */
export function actionHref(block) {
  const href = safeActionUrl(block.href);
  return block.type === 'action' || waitingForField(block) ? href : href || '#';
}

/** @param {HTMLElement} group @param {Block} block */
export function appendActionHint(group, block) {
  if (block.type !== 'action' || waitingForField(block)) return;
  const issue = actionUrlIssue(block.href);
  if (!issue) return;
  const hint = group.ownerDocument.createElement('small');
  const words = issue === 'missing' ? 'No URL yet' : 'Invalid URL';
  hint.textContent = words;
  hint.style.display = 'block';
  const description = group.getAttribute('aria-description');
  group.setAttribute('aria-description', description ? `${words}. ${description}` : words);
  group.append(hint);
}

/** @param {Document} doc @param {Block} block @param {string} label */
export function buildAction(doc, block, label) {
  const href = actionHref(block);
  const link = href ? doc.createElement('a') : null;
  const showButton = block.type === 'action' && !waitingForField(block);
  const node = link ?? doc.createElement(showButton ? 'a' : 'span');
  node.dataset.slot = block.type === 'link' ? 'agility-link' : 'agility-action';
  node.dir = 'auto';
  node.textContent = String(actionWords({ text: block.text, label }));
  const lead = leadStyle(block, !!link);
  if (lead) node.style.cssText = lead;
  if (link) {
    link.href = href;
    if (block.type === 'link') link.style.cssText = 'color: inherit; text-decoration: underline;';
    link.tabIndex = -1;
    link.draggable = false;
    for (const event of ['click', 'auxclick']) link.addEventListener(event, (e) => e.preventDefault());
  }
  return node;
}
