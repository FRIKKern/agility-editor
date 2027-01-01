// The words of a formatted text as they stand in its box (formatted-box.js): put there from the runs, and read back
// only when the browser has written itself.
import { joinRuns } from '../model/paragraph-runs.js';
import { boxText } from '../ops/paragraph-edit.js';
import { runNode } from './run-node.js';
import { wordsOf } from './written-steps.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
const MUTED = 'var(--ui-muted-foreground)', BLOCKS = /^(div|p|li|h\d)$/;
const signOf = (/** @type {Run} */ { bold, italic, href }) => JSON.stringify([!!bold, !!italic, href ?? '']);

/** The words as the DOM has them now. A line break last in it is the one that holds an empty line open.
 * @param {HTMLElement} box */
export function read(box) {
  let text = '';
  const walk = (/** @type {Node} */ node) => {
    for (const part of node.childNodes) {
      if (part.nodeType === 3) text += /** @type {Text} */ (part).data;
      else if (part.nodeName === 'BR') text += part.nextSibling || part.parentNode !== box ? '\n' : '';
      else {
        if (text && BLOCKS.test(part.nodeName.toLowerCase())) text += '\n';
        walk(part);
      }
    }
  };
  walk(box);
  return boxText(text);
}

/** @param {HTMLElement} box */
export function drawing(box) {
  const doc = box.ownerDocument, hold = doc.createElement('br');
  /** @type {ChildNode[]} */ let drawn = [];
  /** @type {string[]} */ let signs = [];

  /** @param {Node} node @param {number} offset */
  function at(node, offset) {
    const range = doc.createRange();
    range.setStart(box, 0);
    range.setEnd(node, offset);
    return range.toString().length;
  }
  /** Where letter `n` is: at the end of what stands before it, or `ahead`, first in what comes after.
   * @param {number} n @param {boolean} [ahead] @returns {[Node, number]} */
  function point(n, ahead = false) {
    const texts = doc.createTreeWalker(box, 4);
    /** @type {[Node, number]} */ let last = [box, 0];
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      const { length } = /** @type {Text} */ (text);
      last = [text, Math.min(n, length)];
      if (n < length || (n === length && !ahead)) break;
      n -= length;
    }
    return last;
  }
  /** The part that is the same as it is drawn stays in the page, so that a browser doesn't check its spelling anew.
   * @param {Run[]} runs */
  function paint(runs) {
    const now = joinRuns(runs).filter(({ text }) => text), marks = now.map(signOf);
    const leaf = (/** @type {Node} */ node) => { while (node.firstChild) node = node.firstChild; return node; };
    const whole = drawn.length === now.length && marks.every((sign, i) => sign === signs[i])
      && [...box.childNodes].filter((node) => node !== hold).every((node, i) => node === drawn[i]
        && leaf(node).nodeType === 3 && leaf(node).textContent === node.textContent);
    if (whole && box.childNodes.length - Number(hold.parentNode === box) === drawn.length) {
      now.forEach(({ text }, i) => {
        const words = /** @type {Text} */ (leaf(/** @type {Node} */ (drawn[i])));
        if (words.data !== text) words.data = text;
      });
    } else {
      box.replaceChildren(...now.map((run) => runNode(doc, run)));
      drawn = [...box.childNodes];
      signs = marks;
    }
    const text = wordsOf(now), hint = text ? '' : /** @type {any} */ (box).placeholder;
    // Without it a browser shows no line for the caret after the last line break, or in an empty box.
    if (!text || text.endsWith('\n')) box.append(hold); else hold.remove();
    if (hint) box.dataset.said = hint; else delete box.dataset.said;
    box.style.setProperty('-webkit-text-fill-color', hint ? MUTED : '');
  }
  return { at, point, paint };
}
