import { articleFlow, articleTarget, reorderArticle } from './article-flow.js';
import { partName } from './article-said.js';
import { stepName } from '../model/block-said.js';
import { frameAt } from '../model/place.js';
import { areaOf, dropOp } from '../core/gesture/drop.js';
import { startDrag, updateDrag, dropDragOps, DRAG_COPY_LABEL } from '../core/gesture/drag.js';
import { startResize, updateResize } from '../core/gesture/resize.js';
import { rehearsal } from './drop-shown.js';
import { measureGrid } from './grid-measure.js';
import { liveBlock, resolvePlaces, selectionFocusTarget } from './grid.js';
import { onceAFrame } from './once-a-frame.js';

export { measureGrid };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {import('../core/gesture/drag.js').Drag | import('../core/gesture/resize.js').ResizeState} State */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ section: Section, frame: string, epoch: number, ids: string[], selGen: number,
 *   fields?: FieldTitles, values?: Record<string, unknown>, flow?: boolean }} Context */
/** @typedef {import('../core/gesture/drag.js').DragOp | import('./article-flow.js').FlowOp} DragOp */
/** @typedef {(ops: DragOp | DragOp[], label: string, planned?: boolean) => void} Commit */
/** @typedef {Pick<PointerEvent, 'clientX' | 'clientY' | 'shiftKey' | 'altKey'>} Point */

const HANDLE = '[data-resize]';
const WIDTH = '[data-resize="e"]';
const THRESHOLD = 4;
const STILL = { x: 0, y: 0, width: 0, height: 0 };
const WIDTH_STEP = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity };

function derivedPlaces(/** @type {Section} */ section, /** @type {string} */ frame) {
  return frameAt(section, frame)?.places ? undefined : resolvePlaces(section, frame);
}

/** @param {HTMLElement} ghost @param {Box} box @param {Box} offset */
function paintGhost(ghost, box, offset) {
  ghost.style.left = `${box.x + offset.x}px`;
  ghost.style.top = `${box.y + offset.y}px`;
  ghost.style.width = `${box.width + offset.width}px`;
  ghost.style.height = `${box.height + offset.height}px`;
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

/** @typedef {NonNullable<ReturnType<typeof measureGrid>>} Measurement */
/** @typedef {{ offset: Box, ghost: HTMLElement | null }} Preview */
/**
 * @typedef {{ id: number, blockId: string, block: HTMLElement, context: Context, state: State | null,
 *   flow: boolean, slot?: ReturnType<typeof articleTarget>,
 *   measurement: Measurement | null, origin: { x: number, y: number }, previews: Preview[], dragged: boolean,
 *   at: PointerEvent, frame: ReturnType<typeof onceAFrame>, drawn?: boolean,
 *   shown?: ReturnType<typeof rehearsal>, proposal?: import('./drop-shown.js').Proposal }} Press
 * @param {HTMLElement} canvas
 * @param {{ context: (id: string) => Context | null, commit: Commit, click?: (id: string) => void }} host
 */
export function createPointer(canvas, host) {
  /** @type {Press | null} */ let press = null;

  function cancel() {
    if (!press) return false;
    const { id, previews, shown, frame } = press;
    press = null;
    frame.end();
    canvas.ownerDocument.defaultView.removeEventListener?.('scroll', scrolled, true);
    shown?.end();
    for (const { ghost } of previews) ghost?.remove();
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    return true;
  }

  function current() {
    if (!press) return null;
    const { block, context } = press;
    const live = host.context(press.blockId);
    if (block.isConnected && canvas.contains(block) && live?.section === context.section
      && live.frame === context.frame && live.epoch === context.epoch && live.selGen === context.selGen) return press;
    cancel();
    return null;
  }

  function start(/** @type {PointerEvent} */ ev, /** @type {string} */ id) {
    if (press || !ev.isPrimary || ev.button !== 0 || ev.defaultPrevented) return;
    const source = /** @type {Element} */ (ev.target);
    const block = liveBlock(canvas, source);
    // A selection commit can repaint during pointerdown. Keep the focus already set on the new block.
    if (!block && !canvas.contains(source)) { ev.preventDefault(); return; }
    const context = host.context(id);
    if (!context || !block) return;
    const dir = /** @type {HTMLElement | null} */ (source.closest(HANDLE))?.dataset.resize;
    const { section, frame, ids } = context;
    const group = ids.length > 1;
    if (dir && group) return;
    const measurement = block.hasAttribute('data-arrangeable') ? measureGrid(canvas) : null;
    /** @type {State | null} */ let state = null;
    if (measurement) {
      const { grid } = measurement, point = measurement.point(ev);
      const derived = derivedPlaces(section, frame);
      state = dir ? startResize(section, frame, id, dir, point, grid, { derived })
        : startDrag(section, frame, ids, point, grid, { derived });
    }
    const previews = [];
    if (state) {
      const members = 'members' in state ? state.members : [{ id, ghost: state.ghost }];
      for (const member of members) {
        const node = member.id === id ? block : selectionFocusTarget(canvas, member.id, null);
        if (!node) { state = null; break; }
        previews.push({ offset: measurement.offset(node, member.ghost), ghost: null });
      }
    }
    // An immovable group still captures the press to tell a click from a drag.
    if (!state && !group) return;
    const origin = state ? { x: state.x0, y: state.y0 } : { x: ev.clientX, y: ev.clientY };
    try { canvas.setPointerCapture(ev.pointerId); } catch { return; }
    if (!canvas.hasPointerCapture(ev.pointerId)) return;
    // Several blocks on a host that can't take a new order still never land on others: they only go sideways.
    const flow = (group || context.flow !== false) && !dir && !ev.altKey && articleFlow(section, frame, ids);
    press = { id: ev.pointerId, blockId: id, block, context, state, previews, measurement, origin, flow,
      dragged: false, at: ev, frame: onceAFrame(canvas.ownerDocument.defaultView, follow) };
    canvas.ownerDocument.defaultView.addEventListener?.('scroll', scrolled, true);
    ev.preventDefault();
    return true;
  }

  /** The press `ev` belongs to, with its newest pointer. */
  function track(/** @type {PointerEvent} */ ev) {
    const active = current();
    if (!active || ev.pointerId !== active.id) return null;
    const { state, measurement, origin } = active;
    active.at = ev;
    if (!active.dragged) {
      const point = state ? measurement.point(ev) : { x: ev.clientX, y: ev.clientY };
      active.dragged = Math.hypot(point.x - origin.x, point.y - origin.y) >= THRESHOLD;
    }
    return active;
  }

  /** What the newest pointer asks for. @param {Press} active */
  function aim(active) {
    const { state, measurement, origin, at } = active, point = measurement.point(at);
    if (active.flow) {
      active.slot = active.context.flow === false ? undefined : articleTarget(canvas, active, at, point);
      if (active.slot) return;
      point.y = origin.y;
    }
    active.state = 'dir' in state ? updateResize(state, point)
      : updateDrag(state, measurement.steps(state, point));
  }

  /** Works out where the drop goes and draws it. @param {Press} active */
  function draw(active) {
    aim(active);
    const { state, previews } = active;
    const boxes = 'members' in state ? state.members.map(({ ghost }) => ghost) : [state.ghost];
    // A free drop closes the rows it leaves, and a row is as tall as what stands in it: the box is where it will land.
    if (!('dir' in state) && !active.flow) {
      active.shown ??= rehearsal(canvas, active.frame.later);
      active.proposal = active.shown.propose(active.context, state);
    }
    const landing = active.proposal?.boxes;
    previews.forEach((preview, i) => {
      // One slot, one outline, however many blocks are on their way there.
      if (active.slot && i) { preview.ghost?.remove(); preview.ghost = null; return; }
      if (!preview.ghost) {
        const ghost = canvas.ownerDocument.createElement('div');
        ghost.dataset.slot = 'agility-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        preview.ghost = ghost;
        canvas.append(ghost);
      }
      const offset = active.slot ? active.measurement.offset(active.slot.node, boxes[i]) : preview.offset;
      paintGhost(preview.ghost, landing?.[i] ?? boxes[i], landing ? STILL : offset);
    });
    active.drawn = true;
  }

  function follow() {
    const active = current();
    if (active?.dragged && active.state) draw(active);
  }
  function scrolled() { if (press?.drawn) press.frame.later(); }

  canvas.addEventListener('pointermove', (ev) => {
    const active = track(ev);
    if (active?.dragged) active.frame.now();
  });
  canvas.addEventListener('pointerup', (ev) => {
    const active = track(ev);
    if (!active) return;
    const { dragged, blockId, context: { section, fields, ids } } = active;
    // A drop stores what the author last saw, not what this pointer would ask for. A resize still follows the pointer.
    if (dragged && active.state && (!active.drawn || 'dir' in active.state)) draw(active);
    const { state, proposal } = active;
    cancel();
    if (!dragged) {
      if (!state || 'members' in state) host.click?.(blockId);
      return;
    }
    if (!state) return;
    if (active.slot) {
      const ops = reorderArticle(section, ids, active.slot.index, active.context.frame, blockId);
      if (ops.length) host.commit(ops, `Moved ${partName(section, ids, fields)}`);
      return;
    }
    const resize = 'dir' in state, planned = Boolean(proposal && !proposal.refused);
    const ops = resize ? [dropOp(state)].filter(Boolean) : proposal?.ops ?? dropDragOps(section, state);
    if (!ops.length) return;
    if (!resize && state.copy) host.commit(ops, DRAG_COPY_LABEL, planned);
    else if ('members' in state) host.commit(ops, 'Moved selected blocks', planned);
    else {
      const name = stepName(section.blocks.find((item) => item.id === blockId), undefined, fields);
      host.commit(ops.length > 1 ? ops : ops[0], `${resize ? 'Resized' : 'Moved'} ${name}`, planned);
    }
  });
  const cancelPress = (/** @type {PointerEvent} */ ev) => { if (ev.pointerId === press?.id) cancel(); };
  canvas.addEventListener('pointercancel', cancelPress);
  canvas.addEventListener('lostpointercapture', cancelPress);
  canvas.addEventListener('dragstart', (ev) => { if (press) ev.preventDefault(); });
  canvas.addEventListener('keydown', (ev) => {
    if (press || ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.isComposing || ev.keyCode === 229) return;
    const block = liveBlock(canvas, ev.target);
    if (!block?.hasAttribute('data-arrangeable')) return;
    const context = host.context(block.dataset.blockId);
    if (context?.ids.length === 1) widthKey(ev, context, block, host.commit);
  });
  return { start, cancel, check: current };
}
