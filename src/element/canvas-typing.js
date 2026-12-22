// Everything about keys that reach the canvas before a block is open for them, mounted in one place.
import { blockInserter } from './block-insert.js';
import { keyQueue } from './key-queue.js';
import { strayTyping } from './stray-typing.js';

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {(text: string) => string} say @param {ReturnType<typeof import('./canvas-writing.js').canvasWriter>} open */
export function canvasTyping(canvas, ctrl, say, open) {
  const queue = keyQueue(canvas, ctrl);
  strayTyping(canvas, ctrl, open, queue);
  return { insertBlock: blockInserter(canvas, ctrl, say, open), typeKeys: queue.type, keysSent: queue.sent };
}
