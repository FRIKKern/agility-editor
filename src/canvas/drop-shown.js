// Where a carried block will land. A drop closes the rows it leaves empty, and each row is as tall as what stands in
// it, so the place can't be read off the page as it is drawn now. While the drag lasts, the page after the drop stands
// out of sight beside the canvas, drawn by the same renderer, and the block's box is read there. The canvas the author
// sees is not touched, so nothing moves while they carry.
import { closeGestureRows } from '../ops/remove-block.js';
import { dropDragOps } from '../core/gesture/drag.js';
import { articleColumn, canvasRows } from './frames.js';
import { frameAt, keepRoom, paintArea, renderCanvas, resolvePlaces } from './grid.js';
import { dropRows } from './row-flow.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {import('../core/gesture/drag.js').Drag} Drag */
/** @typedef {import('./pointer.js').Context} Context */
/** @typedef {import('../model/types.js').Section} Section */

// Its frame has no height, so it makes no page longer, whatever it stands in. The page inside has its own.
const FRAME = { position: 'fixed', top: '0', left: '0', height: '0', overflow: 'hidden', visibility: 'hidden' };

/** The steps a drop makes. One that would cover another block goes past it instead, on a page with rows.
 * @param {Context} context @param {Drag} state @returns {any[]} */
export function dropSteps({ section, frame, ids, flow }, state) {
  const { pitch } = 'members' in state ? state.grid : state.m;
  const past = state.copy ? null
    : dropRows(section, ids, state.target, state.ghost.y / pitch + 1, frame, flow !== false);
  return past?.ops ?? dropDragOps(section, state);
}

/** `section` without its words. They don't change in a drop, and copying them for each new place is most of the work.
 * @param {Section} section @returns {any} */
const bareOf = (section) => ({ ...section, blocks: section.blocks.map(({ id, type }) => ({ id, type })) });

/** `page` with the places and the new blocks of `ops` in it. Not step by step: when a row closes, all that stands below
 * gets a step, and each would copy the page. @param {Section} page @param {string} frame @param {any[]} ops
 * @returns {Section} */
export function placed(page, frame, ops) {
  const places = { ...resolvePlaces(page, frame) }, blocks = [...page.blocks];
  for (const { op, id, area, z, afterId, block, frame: on } of ops) {
    // A move on the wide page can bring steps for the phone page too.
    if (op === 'place' && on === frame) places[id] = { ...places[id], area, ...(z !== undefined && { z }) };
    else if (op === 'insert-after') blocks.splice(blocks.findIndex((each) => each.id === afterId) + 1, 0, block);
  }
  const frames = { ...page.layout.frames, [frame]: { ...frameAt(page, frame), places } };
  return { ...page, blocks, layout: { ...page.layout, frames } };
}

/** The section once `state` is dropped, as the editor's own commit plans it, and the blocks that were carried.
 * @param {Context} context @param {Drag} state @param {Section} bare its places alone @param {any[]} ops its steps */
function dropped({ section, frame, ids }, state, bare, ops) {
  const copies = ops.some(({ op }) => op === 'insert-after');
  const grid = ops.length && ops.every(({ op }) => op === 'place');
  const next = placed(bare, frame, grid ? closeGestureRows(bare, ops) : ops);
  const landed = copies ? ops.filter(({ op }) => op === 'place').map(({ id }) => id) : null;
  const from = new Map(ops.filter(({ op }) => op === 'insert-after').map(({ block, afterId }) => [block.id, afterId]));
  const words = new Map(section.blocks.map((block) => [block.id, block]));
  return {
    next, ids: landed ?? ('members' in state ? state.members.map(({ id }) => id) : ids),
    /** With the words, to draw. */
    whole: () => ({ ...next,
      blocks: next.blocks.map(({ id }) => words.get(id) ?? { ...words.get(from.get(id)), id }) }),
  };
}

/** The page after a drop, drawn once out of sight when the drag begins. After that only the places in it change, so a
 * new place costs one small layout and no new page. @param {HTMLElement} canvas the one the author sees */
export function rehearsal(canvas) {
  // One, or two: a page can lose or get back the look of an article when blocks stand beside each other. A copy is one
  // block more once it is off its place.
  /** @type {Map<string, HTMLElement>} */ const stages = new Map();
  /** @type {HTMLElement | null} */ let hidden = null;
  /** @type {Section | undefined} */ let bare;
  let last = '';
  /** @type {Box[] | null} */ let boxes = null;

  /** @param {Section} next @param {() => Section} whole @param {Context} context */
  function drawn(next, whole, { frame, fields, values }) {
    const look = `${articleColumn(next)} ${next.blocks.length}`, made = stages.get(look);
    if (made) return made;
    if (!hidden) {
      hidden = canvas.ownerDocument.createElement('div');
      hidden.inert = true;
      hidden.setAttribute('aria-hidden', 'true');
      Object.assign(hidden.style, FRAME);
      canvas.after(hidden);
    }
    const stage = /** @type {HTMLElement} */ (canvas.cloneNode(false));
    stages.set(look, stage);
    Object.assign(stage.style, { boxSizing: 'border-box', width: `${canvas.getBoundingClientRect().width}px` });
    hidden.append(stage);
    renderCanvas(stage, whole(), frame, { selected: [], lifted: null, fields, values, fitContent: true });
    keepRoom(stage);
    // A picture that arrives meanwhile can make its row taller.
    stage.addEventListener('load', () => { last = ''; }, true);
    return stage;
  }

  /** @param {Context} context @param {Drag} state @param {any[]} ops */
  function read(context, state, ops) {
    const { next, ids, whole } = dropped(context, state, bare, ops), stage = drawn(next, whole, context);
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
      try {
        bare ??= bareOf(context.section);
        // Over a row the same place on the grid can mean above it or below.
        const ops = dropSteps({ ...context, section: bare }, state);
        const at = `${state.target} ${ops.map(({ id, area }) => `${id} ${area}`)}`;
        if (at === last) return boxes;
        last = at;
        boxes = read(context, state, ops);
      } catch { boxes = null; }
      return boxes;
    },
    end() { hidden?.remove(); },
  };
}
