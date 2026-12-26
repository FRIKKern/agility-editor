// Where a carried block will land. A drop closes the rows it leaves empty, and each row is as tall as what stands in
// it, so the place can't be read off the page as it is drawn now. While the drag lasts, the page after the drop stands
// out of sight beside the canvas, drawn by the same renderer, and the block's box is read there. The canvas the author
// sees is not touched, so nothing moves while they carry.
import { closeGesture } from '../ops/close-rows.js';
import { dropDragOps } from '../core/gesture/drag.js';
import { dropOp } from '../core/gesture/drop.js';
import { runSteps } from '../ops/run-steps.js';
import { articleFlow } from './article-order.js';
import { refusal, wouldCover } from './covered.js';
import { articleColumn } from './frames.js';
import { frameAt, keepRoom, paintArea, renderCanvas } from './grid.js';
import { moveSpace } from './moved-space.js';
import { dropRows } from './row-flow.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {import('../core/gesture/drag.js').Drag} Drag */
/** @typedef {import('./pointer.js').Context} Context */
/** @typedef {import('../model/types.js').Section} Section */
/** The steps to store, and the boxes the carried blocks will have on the canvas; null when they can't be drawn ahead.
 * `why`: the drop is not made, and the boxes stand where the blocks do. `left`: a block goes out of its row, and will
 * stand above (-1) or below (1) it.
 * @typedef {{ ops: any[], boxes: Box[] | null, refused: boolean,
 *   why?: import('./covered.js').Refusal | null, left?: number }} Proposal */

// Its frame has no height, so it makes no page longer, whatever it stands in. The page inside has its own.
const FRAME = { position: 'fixed', top: '0', left: '0', height: '0', overflow: 'hidden', visibility: 'hidden' };

/** The words don't change in a drop, and copying them for each new place is most of the work.
 * @param {Section} section @returns {Section} */
const bareOf = (section) => /** @type {any} */ ({ ...section,
  blocks: section.blocks.map(({ id, type }) => ({ id, type })) });

/** The steps of a drop, and the page once they are made: worked out by the editor's own steps, once. The box is drawn
 * from that page, and those steps are the ones that are stored.
 * @param {any[]} ops @param {Section} bare @param {Map<string, Section>} copied the page with the same copies in it,
 * from the place before
 * @returns {{ ops: any[], page: Section }} */
function planned(ops, bare, copied) {
  if (!ops.length) return { ops, page: bare };
  const copies = ops.filter(({ op }) => op === 'insert-after');
  if (!copies.length && ops.some(({ op }) => op !== 'place')) return { ops, page: runSteps(bare, ops) };
  if (!copies.length) {
    const closed = closeGesture(bare, ops);
    return { ops: closed.ops, page: closed.section };
  }
  const which = copies.map(({ afterId, block }) => `${afterId} ${block.id}`).join();
  if (!copied.has(which)) copied.set(which, runSteps(bare, copies));
  return { ops, page: runSteps(copied.get(which), ops.filter(({ op }) => op === 'place')) };
}

/** How far down the lower edge of block `id` goes. On an article's wide page more rows show nothing, and in the rows of
 * the next block they would keep every block from passing another: so it stops where that one begins.
 * @param {Section} section @param {string} frame @param {string} id
 * @param {import('../core/gesture/drop.js').Area} orig */
function lowest(section, frame, id, orig) {
  if (frame !== 'wide' || !articleFlow(section, frame, id)) return Infinity;
  const { blocks } = section, next = blocks[blocks.findIndex((block) => block.id === id) + 1];
  return next ? Math.max(orig[2], section.layout.frames.wide.places[next.id].area[0]) : Infinity;
}

/** What letting go of an edge would do. Pulled with Alt a block grows both ways, so its first corner moves: then it
 * can't be laid over another. @param {Context} context @param {import('../core/gesture/resize.js').ResizeState} state
 * @returns {Proposal} */
export function pulled({ section, frame, ids, fields }, state) {
  const [top, left, bottom, right] = state.target;
  const ops = [dropOp({ ...state,
    target: [top, left, Math.min(bottom, lowest(section, frame, state.id, state.orig)), right] })].filter(Boolean);
  return { ops, boxes: null, refused: true, why: wouldCover(section, ops, frame, ids, fields) };
}

/** The page after a drop, drawn once out of sight when the drag begins. After that only the places in it change, so a
 * new place costs one small layout and no new page. @param {HTMLElement} canvas the one the author sees
 * @param {() => void} changed a picture in it got its size, or failed: the same drop can land elsewhere */
export function rehearsal(canvas, changed) {
  // One, or two: a page can lose or get back the look of an article when blocks stand beside each other. A copy is one
  // block more once it is off its place.
  /** @type {Map<string, HTMLElement>} */ const stages = new Map();
  /** @type {HTMLElement | null} */ let hidden = null;
  /** @type {Section | undefined} */ let bare;
  /** @type {Map<string, Section>} */ const copied = new Map();
  /** The places the drag has been at: a hand goes back and forth. @type {Map<string, Proposal>} */
  const known = new Map();

  /** The page after the drop, with the words. A copy brought its own. @param {Section} next @param {Section} section
   * @returns {Section} */
  function withWords(next, section) {
    const words = new Map(section.blocks.map((block) => [block.id, block]));
    return { ...next, blocks: next.blocks.map((block) => words.get(block.id) ?? block) };
  }

  /** @param {Section} next with its words @param {Context} context */
  function drawn(next, { frame, fields, values }) {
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
    renderCanvas(stage, next, frame, { selected: [], lifted: null, fields, values, fitContent: true });
    keepRoom(stage);
    const again = () => { known.clear(); changed(); };
    stage.addEventListener('load', again, true);
    stage.addEventListener('error', again, true);
    return stage;
  }

  /** Where `ids` stand among the blocks of `on`. @param {HTMLElement} on @param {string[]} ids */
  function boxesIn(on, ids) {
    const from = on.getBoundingClientRect(), nodes = /** @type {HTMLElement[]} */ ([...on.children]);
    return !from.width ? null : ids.map((id) => {
      const { left, top, width, height } = nodes.find((node) => node.dataset.blockId === id).getBoundingClientRect();
      return { x: left - from.left - on.clientLeft, y: top - from.top - on.clientTop, width, height };
    });
  }

  /** @param {Section} page @param {Context} context @param {string[]} ids */
  function read(page, context, ids) {
    const next = withWords(page, context.section), stage = drawn(next, context);
    const rows = moveSpace(stage, next, context.frame, frameAt(next, context.frame).cols);
    const nodes = /** @type {HTMLElement[]} */ ([...stage.children]);
    const at = new Map(next.blocks.map(({ id }, i) => [id, rows[i].area]));
    for (const node of nodes) {
      const area = at.get(node.dataset.blockId);
      if (node.dataset.area !== area.join()) paintArea(node, area);
    }
    return boxesIn(stage, ids);
  }

  /** @param {Context} context @param {Drag} state @param {ReturnType<typeof dropRows>} past @returns {Proposal} */
  function propose(context, state, past) {
    const { section, frame, fields } = context;
    bare ??= bareOf(section);
    const steps = past?.ops ?? dropDragOps(section, state);
    let plan;
    // Steps the editor refuses are stored as they are: that says why.
    try { plan = planned(steps, bare, copied); } catch { return { ops: steps, boxes: null, refused: true }; }
    const own = 'members' in state ? state.members.map(({ id }) => id) : context.ids;
    const landing = state.copy ? plan.ops.filter(({ op }) => op === 'place').map(({ id }) => id) : own;
    // In one column a host that takes no new order can only go over the others.
    const apart = context.flow !== false || !articleFlow(section, frame, own);
    const why = apart && plan.ops.length ? refusal(section, plan.page, frame, landing, fields) : null;
    let boxes = null;
    // Nothing is stored: it stays where it stands. Nothing is laid out: the plain outline stays.
    try { boxes = why || !plan.ops.length ? boxesIn(canvas, own) : read(plan.page, context, landing); } catch {}
    return { ops: why ? [] : plan.ops, boxes, refused: false, why, left: past?.left };
  }

  return {
    /** Where every block stands once `ops` are made (soft-room.js), on the canvas; null when that can't be told.
     * @param {Context} context @param {any[]} ops @returns {Map<string, Box> | null} */
    after(context, ops) {
      const { section } = context, ids = section.blocks.map(({ id }) => id);
      bare ??= bareOf(section);
      try {
        const boxes = read(ops.length ? runSteps(bare, ops) : bare, context, ids);
        return boxes && new Map(ids.map((id, i) => [id, boxes[i]]));
      } catch { return null; }
    },
    /** What letting go now would do, and where it would show. Worked out once for each place.
     * @param {Context} context @param {Drag} state @returns {Proposal} */
    propose(context, state) {
      const { section, frame, ids, flow } = context, { pitch } = 'members' in state ? state.grid : state.m;
      const past = state.copy ? null
        : dropRows(section, ids, state.target, state.ghost.y / pitch + 1, frame, flow !== false);
      // Over a row the same place on the grid can mean above it or below.
      const at = `${state.target} ${past?.ops.map((op) => `${op.op} ${'area' in op ? `${op.id} ${op.area}` : ''}`)}`;
      if (!known.has(at)) known.set(at, propose(context, state, past));
      return known.get(at);
    },
    end() { hidden?.remove(); },
  };
}
