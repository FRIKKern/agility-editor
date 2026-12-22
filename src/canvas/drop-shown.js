// Where a carried block will land. A drop closes the rows it leaves empty, and each row is as tall as what stands in
// it, so the place can't be read off the page as it is drawn now. While the drag lasts, the page after the drop stands
// out of sight beside the canvas, drawn by the same renderer, and the block's box is read there. The canvas the author
// sees is not touched, so nothing moves while they carry.
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyOp } from '../ops/place.js';
import { closeGestureRows } from '../ops/remove-block.js';
import { dropDragOps } from '../core/gesture/drag.js';
import { articleColumn, canvasRows } from './frames.js';
import { frameAt, keepRoom, paintArea, renderCanvas } from './grid.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {import('../core/gesture/drag.js').Drag} Drag */
/** @typedef {import('./pointer.js').Context} Context */
/** @typedef {import('../model/types.js').Section} Section */

// No height of its own, so it makes no page longer, whatever it stands in.
const HIDDEN = { position: 'fixed', top: '0', left: '0', height: '0', overflow: 'hidden', boxSizing: 'border-box',
  visibility: 'hidden' };

/** The section once `state` is dropped, as the editor's own commit plans it, and the blocks that were carried.
 * @param {Context} context @param {Drag} state */
function dropped({ section, ids }, state) {
  const ops = /** @type {any[]} */ (dropDragOps(section, state)), copies = ops.some(({ op }) => op === 'insert-after');
  const plan = ops.length && !copies ? closeGestureRows(section, ops) : ops;
  const next = plan.reduce((page, op) => (op.op === 'place' ? applyOp : applyInsertAfter)(page, op).section, section);
  const landed = copies ? ops.filter(({ op }) => op === 'place').map(({ id }) => id) : null;
  return { next, ids: landed ?? ('members' in state ? state.members.map(({ id }) => id) : ids) };
}

/** The page after a drop, drawn once out of sight when the drag begins. After that only the places in it change, so a
 * new place costs one small layout and no new page. @param {HTMLElement} canvas the one the author sees */
export function rehearsal(canvas) {
  // Two at the most: a page can lose or get back the look of an article when blocks stand beside each other.
  /** @type {Map<boolean, HTMLElement>} */ const stages = new Map();
  let last = '';
  /** @type {Box[] | null} */ let boxes = null;

  /** @param {Section} next @param {Context} context */
  function drawn(next, { frame, fields, values }) {
    const look = articleColumn(next), made = stages.get(look);
    if (made) return made;
    const stage = /** @type {HTMLElement} */ (canvas.cloneNode(false));
    stages.set(look, stage);
    stage.inert = true;
    stage.setAttribute('aria-hidden', 'true');
    Object.assign(stage.style, HIDDEN, { width: `${canvas.getBoundingClientRect().width}px` });
    canvas.after(stage);
    renderCanvas(stage, next, frame, { selected: [], lifted: null, fields, values, fitContent: true });
    keepRoom(stage);
    // A picture that arrives meanwhile can make its row taller.
    stage.addEventListener('load', () => { last = ''; }, true);
    return stage;
  }

  /** @param {Context} context @param {Drag} state */
  function read(context, state) {
    const { next, ids } = dropped(context, state), stage = drawn(next, context);
    const { rows } = canvasRows(next, context.frame, frameAt(next, context.frame).cols);
    const nodes = /** @type {HTMLElement[]} */ ([...stage.children]);
    nodes.forEach((node, i) => { if (node.dataset.area !== rows[i].area.join()) paintArea(node, rows[i].area); });
    const from = stage.getBoundingClientRect();
    if (!from.width) return null;
    return ids.map((id) => {
      const { left, top, width, height } = nodes.find((node) => node.dataset.blockId === id).getBoundingClientRect();
      return { x: left - from.left - stage.clientLeft, y: top - from.top - stage.clientTop, width, height };
    });
  }

  return {
    /** The boxes the carried blocks will have on the canvas, read again only when the drop would land somewhere else;
     * null when nothing is laid out or the drop can't be drawn ahead. @param {Context} context @param {Drag} state */
    boxes(context, state) {
      const at = `${state.target}`;
      if (at === last) return boxes;
      last = at;
      try { boxes = read(context, state); } catch { boxes = null; }
      return boxes;
    },
    end() { for (const stage of stages.values()) stage.remove(); },
  };
}
