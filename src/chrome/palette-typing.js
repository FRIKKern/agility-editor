// Typing right after + Block: which of a new block's words are typed first and where, what the author does next, and
// the words typed while the block still waits for the save before it.
import { keepKey, spelled } from '../canvas/typed-keys.js';
import { textField } from '../canvas/text-host.js';
import { canvasLabel } from '../model/block-name.js';
import { isMetric } from '../model/block-words.js';

/** @typedef {import('../model/types.js').Block} Block */

const ON_CANVAS = ['heading', 'text', 'quote', 'label'];
/** The blocks whose words are written in Block content. A Form is not one: its title is only one of its parts. */
const IN_PANEL = ['callout', 'list'];

/** Whether the block's words are typed where they stand on the page. @param {Block | undefined} block */
export const typedOnCanvas = (block) => ON_CANVAS.includes(textField(block) ?? '');

/** Opens the new, selected block's first sample words in Block content, as Enter on the block does.
 * @param {{ dispatchEvent?: (event: Event) => boolean }} editor @param {Block} block @param {Document} doc */
export function openInPanel(editor, block, doc) {
  if (!IN_PANEL.includes(block.type)) return;
  editor.dispatchEvent?.(new (doc.defaultView?.CustomEvent ?? CustomEvent)('bp-agility:edit-block', {
    bubbles: true, cancelable: true, detail: { id: block.id, label: canvasLabel(block) },
  }));
}

/** What to do with a new block that does not open on the page. @param {Block} block */
export function nextStep(block) {
  if (block.type === 'list') return 'Type the first point. Enter goes to the next.';
  if (block.type === 'form') return 'Write its title and questions in Block content.';
  if (block.type === 'figure') return 'Choose a picture in Block content.';
  if (block.type !== 'callout') return '';
  return isMetric(block) ? 'Type the first figure in Block content.' : 'Type its words in Block content.';
}

/** Keeps what is typed in `content` while `waiting`, so the block gets it. `changed` hears each key.
 * @param {HTMLElement} content @param {() => boolean} waiting @param {() => void} changed */
export function typedAhead(content, waiting, changed) {
  /** @type {string[]} */ let keys = [];
  content.addEventListener('keydown', (event) => {
    if (waiting() && keepKey(keys, event)) changed();
  }, true);
  const take = () => { const kept = keys; keys = []; return kept; };
  return {
    take,
    /** For the palette's status line, while it waits. */
    said: () => keys.length ? ` Your words go in it: “${spelled(keys)}”` : '',
    /** For the status line that says why no block was added. */
    lost: () => keys.length ? ` Your words were not added: “${spelled(take())}”` : '',
  };
}
