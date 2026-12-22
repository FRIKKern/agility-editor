// The words of a block that a reader sees, slot by slot, for starter-words.js: what a surface draws, not what is
// stored. A list or a form is read as every surface reads it, and a list filled from a field is its field's words.
import { actionWords, blockWords, headingWords, isMetric, paragraphWords } from '../model/block-words.js';
import { boundField } from '../model/bound-display.js';
import { formQuestions, formWords } from '../model/form-words.js';
import { listItem, listLines } from '../model/list-items.js';
import { append, blank, flatOne, put, recordOrBlank, textOr } from './starter-words-read.js';

/** @typedef {import('./starter-words-read.js').Memo} Memo */

/** A list's items by their place in it, and the items below them. @param {Record<string, unknown>} block
 * @param {Record<string, unknown>} out */
function listSlots(block, out) {
  /** @type {string[]} */ const items = [], below = [];
  if (boundField(block)) append(items, textOr(block.content) || textOr(block.text));
  else {
    const stored = flatOne(block.items);
    for (let i = 0; i < stored.length; i++) {
      const { text, lists } = listItem(stored[i]);
      append(items, text);
      for (let j = 0; j < lists.length; j++) {
        const lines = listLines(lists[j]);
        for (let k = 0; k < lines.length; k++) append(below, lines[k].text);
      }
    }
  }
  put(out, 'items', items);
  put(out, 'below', below);
}

/** @param {Record<string, unknown>} block @param {Record<string, unknown>} out */
function formSlots(block, out) {
  const words = formWords(block);
  if (!words) return;
  put(out, 'title', words.title);
  put(out, 'intro', words.intro);
  /** @type {string[]} */ const asked = [];
  for (let i = 0; i < words.fields.length; i++) append(asked, words.fields[i].label);
  put(out, 'question', asked);
}

/** Canonical slots for the words a reader sees, including headings saved by earlier templates.
 * @param {Record<string, unknown>} block as `displayBlock` gives it @param {Memo} seen
 * @returns {Record<string, unknown>} */
export function visibleSlots(block, seen) {
  const type = block.type, out = blank();
  put(out, 'type', type);
  switch (type) {
    case 'heading': put(out, 'heading', headingWords(block)); return out;
    case 'paragraph': put(out, 'text', paragraphWords(/** @type {never} */ (block))); return out;
    case 'action': put(out, 'label', actionWords(block)); return out;
    case 'list': listSlots(block, out); return out;
    case 'form': formSlots(block, out); return out;
    case 'quote':
    case 'callout': {
      const words = recordOrBlank(blockWords(block), seen);
      put(out, 'title', words.title);
      put(out, 'text', words.text);
      put(out, 'attribution', words.attribution);
      return out;
    }
    default: return block;
  }
}

/** The inspector's name for a visible word slot, or '' when it has none. @param {Record<string, unknown>} block
 * @param {string} slot @param {number} index */
export function wordField(block, slot, index) {
  if (slot === 'below') return '';
  if (block.type === 'form') return slot === 'question' ? `form-label-${formQuestions(block)[index]?.index}`
    : `form-${slot}`;
  if (isMetric(block)) return slot === 'title' ? 'metricFigure' : 'metricLabel';
  if (slot === 'text' && block.type === 'callout') return 'body';
  if (slot === 'text' && block.type === 'quote') return 'quote';
  return slot === 'items' ? 'list-item' : slot;
}
