// What the canvas says aloud: an alert for what couldn't be done, and politely how many blocks are selected.
import { VISUALLY_HIDDEN } from '../chrome/visually-hidden.js';

const statuses = new WeakMap(), counts = new WeakMap();
let statusId = 0;

/** @param {HTMLElement} canvas @param {string} text */
export function announce(canvas, text) {
  let status = statuses.get(canvas);
  if (!status) {
    status = canvas.ownerDocument.createElement('div');
    status.dataset.slot = 'agility-status';
    status.id = `agility-status-${++statusId}`;
    status.setAttribute('role', 'alert');
    status.style.cssText = `position:absolute;${VISUALLY_HIDDEN}`;
    statuses.set(canvas, status);
  }
  if (status.parentNode !== canvas.parentNode) canvas.parentElement?.append(status);
  status.textContent = text;
  return status.id;
}

/** The polite status beside the canvas that says the selection count; there before it first speaks, so it is heard.
 * @param {HTMLElement} canvas @returns {HTMLElement} */
function countStatus(canvas) {
  let status = counts.get(canvas)?.status;
  if (!status) {
    status = canvas.ownerDocument.createElement('div');
    status.dataset.slot = 'agility-count';
    status.setAttribute('role', 'status');
    status.style.cssText = `position:absolute;${VISUALLY_HIDDEN}`;
    counts.set(canvas, { status, n: 0 });
  }
  if (status.parentNode !== canvas.parentNode) canvas.parentElement?.append(status);
  return status;
}

/** Says, politely, that words in `n` blocks are marked with the mouse (select-across.js), or takes it back.
 * @param {HTMLElement} canvas @param {number} n */
export const sayMarked = (canvas, n) => {
  countStatus(canvas).textContent = n ? `Text in ${n} block${n > 1 ? 's' : ''} selected` : '';
};

/** Says how many blocks are selected when a selection of more than one grows, shrinks or ends. One block selected
 * by moving focus is already said by that block's description. @param {HTMLElement} canvas @param {number} n */
export function sayCount(canvas, n) {
  const status = countStatus(canvas), before = counts.get(canvas).n;
  counts.get(canvas).n = n;
  if (n === before || (n < 2 && before < 2 && !status.textContent)) return;
  status.textContent = n ? `${n} block${n > 1 ? 's' : ''} selected` : 'No blocks selected';
}
