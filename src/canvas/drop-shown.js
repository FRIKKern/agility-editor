// Where a carried block will land. A drop closes the rows it leaves empty, and each row is as tall as what stands in
// it, so the place can't be read off the page as it is drawn now. The page after the drop is drawn once for each new
// place, out of sight and beside the canvas, by the same renderer, and the block's box is read there. The canvas the
// author sees is not touched, so nothing moves while they carry.
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyOp } from '../ops/place.js';
import { closeGestureRows } from '../ops/remove-block.js';
import { dropDragOps } from '../core/gesture/drag.js';
import { keepRoom, renderCanvas } from './grid.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {import('../core/gesture/drag.js').Drag} Drag */
/** @typedef {import('./pointer.js').Context} Context */

const HIDDEN = { position: 'fixed', top: '0', left: '0', boxSizing: 'border-box', visibility: 'hidden' };

/** The section once `state` is dropped, as the editor's own commit plans it, and the blocks that were carried.
 * @param {Context} context @param {Drag} state */
function dropped({ section, ids }, state) {
  const ops = /** @type {any[]} */ (dropDragOps(section, state)), copies = ops.some(({ op }) => op === 'insert-after');
  const plan = ops.length && !copies ? closeGestureRows(section, ops) : ops;
  const next = plan.reduce((page, op) => (op.op === 'place' ? applyOp : applyInsertAfter)(page, op).section, section);
  const landed = copies ? ops.filter(({ op }) => op === 'place').map(({ id }) => id) : null;
  return { next, ids: landed ?? ('members' in state ? state.members.map(({ id }) => id) : ids) };
}

/** The boxes the carried blocks will have on the canvas, or null where nothing is laid out. The hidden page is gone
 * again before anyone else can look. @param {HTMLElement} canvas the one the author sees @param {Context} context
 * @param {Drag} state @returns {Box[] | null} */
function rehearse(canvas, context, state) {
  const { next, ids } = dropped(context, state), { frame, fields, values } = context;
  const stage = /** @type {HTMLElement} */ (canvas.cloneNode(false));
  Object.assign(stage.style, HIDDEN, { width: `${canvas.getBoundingClientRect().width}px` });
  canvas.after(stage);
  try {
    renderCanvas(stage, next, frame, { selected: [], lifted: null, fields, values, fitContent: true });
    keepRoom(stage);
    const from = stage.getBoundingClientRect(), nodes = [...stage.children];
    if (!from.width) return null;
    return ids.map((id) => {
      const node = nodes.find((each) => /** @type {HTMLElement} */ (each).dataset.blockId === id);
      const { left, top, width, height } = node.getBoundingClientRect();
      return { x: left - from.left - stage.clientLeft, y: top - from.top - stage.clientTop, width, height };
    });
  } finally { stage.remove(); }
}

/** Reads the boxes again only when the drop would land somewhere else; null when it can't be drawn ahead.
 * @param {HTMLElement} canvas */
export function rehearsal(canvas) {
  let last = '';
  /** @type {Box[] | null} */ let boxes = null;
  return (/** @type {Context} */ context, /** @type {Drag} */ state) => {
    const at = `${state.copy} ${state.target}`;
    if (at === last) return boxes;
    last = at;
    try { boxes = rehearse(canvas, context, state); } catch { boxes = null; }
    return boxes;
  };
}
