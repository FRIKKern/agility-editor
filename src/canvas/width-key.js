// The keys on a block's width: F2 goes to it, and the arrows, Home and End change it.
import { areaOf, dropOp } from '../core/gesture/drop.js';
import { stepName } from '../model/block-said.js';
import { frameAt } from '../model/place.js';
import { liveBlock, resolvePlaces } from './grid.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./pointer.js').Context} Context */
/** @typedef {import('./pointer.js').Commit} Commit */
const WIDTH = '[data-resize="e"]';
const WIDTH_STEP = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity };

export function derivedPlaces(/** @type {Section} */ section, /** @type {string} */ frame) {
  return frameAt(section, frame)?.places ? undefined : resolvePlaces(section, frame);
}

/** @param {HTMLElement} canvas @param {{ context: (id: string) => Context | null, commit: Commit }} host
 * @param {() => unknown} pressed whether a pointer has a block */
export function widthKeys(canvas, host, pressed) {
  canvas.addEventListener('keydown', (ev) => {
    if (pressed() || ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.isComposing || ev.keyCode === 229) return;
    const block = liveBlock(canvas, ev.target);
    if (!block?.hasAttribute('data-arrangeable')) return;
    const context = host.context(block.dataset.blockId);
    if (context?.ids.length === 1) widthKey(ev, context, block, host.commit);
  });
}

/** @param {KeyboardEvent} ev @param {Context} context @param {HTMLElement} block @param {Commit} commit */
function widthKey(ev, { section, frame, fields }, block, commit) {
  const slider = /** @type {HTMLElement | null} */ (block.querySelector(WIDTH));
  if (!slider) return;
  if (ev.target === block && ev.key === 'F2') {
    ev.preventDefault();
    slider.focus();
    return;
  }
  if (ev.shiftKey) return;
  if (ev.target !== slider) return;
  if (ev.key === 'Escape') { ev.preventDefault(); block.focus(); return; }
  if (!Object.hasOwn(WIDTH_STEP, ev.key)) return;
  ev.preventDefault();
  const id = block.dataset.blockId, derived = derivedPlaces(section, frame);
  const orig = areaOf(section, frame, id, derived);
  const [r0, c0, r1, c1] = orig;
  const end = Math.max(c0 + 1, Math.min(frameAt(section, frame).cols + 1, c1 + WIDTH_STEP[ev.key]));
  const op = dropOp({ sid: section.id, frame, id, orig, target: [r0, c0, r1, end], derived });
  if (op) {
    const name = stepName(section.blocks.find((item) => item.id === id), undefined, fields);
    commit(op, `Resized ${name}`);
  }
}
