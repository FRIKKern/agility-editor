import { articleFlow, articleTarget } from './article-flow.js';
import { startDrag, updateDrag } from '../core/gesture/drag.js';
import { startResize, updateResize } from '../core/gesture/resize.js';
import { pulled, rehearsal } from './drop-shown.js';
import { glides } from './feel.js';
import { edgeScroll, holdBlocks, landingLine, pulledBy, pullSize, showGhosts } from './ghosts.js';
import { measureGrid } from './grid-measure.js';
import { liveBlock, selectionFocusTarget } from './grid.js';
import { inWindow, MOTION, staysPut, storeDrop } from './let-go.js';
import { onceAFrame } from './once-a-frame.js';
import { holdRoom } from './soft-room.js';
import { derivedPlaces, widthKey } from './width-key.js';

export { measureGrid };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../core/gesture/drag.js').Drag | import('../core/gesture/resize.js').ResizeState} State */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ section: Section, frame: string, epoch: number, ids: string[], selGen: number,
 *   fields?: FieldTitles, values?: Record<string, unknown>, flow?: boolean }} Context */
/** @typedef {import('../core/gesture/drag.js').DragOp | import('./article-flow.js').FlowOp} DragOp */
/** `how`: what stands for the words in little room, for a drop that is not made.
 * @typedef {{ left?: number, how?: { short: string } }} Planned */
/** @typedef {(ops: DragOp | DragOp[], label: string, planned?: Planned) => void} Commit */
/** @typedef {Pick<PointerEvent, 'clientX' | 'clientY' | 'shiftKey' | 'altKey'>} Point */

const HANDLE = '[data-resize]';
const THRESHOLD = 4;
/** In "soft", how long a press has lasted when the page after a drop is drawn out of sight, in ms. A quick click never
 * comes that far. */
const RESTS = 60;

/** @typedef {NonNullable<ReturnType<typeof measureGrid>>} Measurement */
/** @typedef {import('./ghosts.js').Preview} Preview */
/**
 * @typedef {{ id: number, blockId: string, block: HTMLElement, context: Context, state: State | null,
 *   flow: boolean, slot?: ReturnType<typeof articleTarget>,
 *   measurement: Measurement | null, origin: { x: number, y: number }, previews: Preview[], dragged: boolean,
 *   from: { x: number, y: number, page: number }, hold?: ReturnType<typeof holdBlocks>,
 *   size?: import('./size-in-hand.js').Size,
 *   at: PointerEvent, frame: ReturnType<typeof onceAFrame>, drawn?: boolean,
 *   room?: import('./soft-room.js').Room, shown?: ReturnType<typeof rehearsal>, proposal?: import('./drop-shown.js').Proposal }} Press
 * @param {HTMLElement} canvas
 * @param {{ context: (id: string) => Context | null, commit: Commit,
 *   click?: (id: string, mouse: boolean) => void }} host
 */
export function createPointer(canvas, host) {
  /** @type {Press | null} */ let press = null;

  function cancel() {
    if (!press) return false;
    const { id, previews, shown, frame, hold, size } = press;
    press = null;
    frame.end();
    canvas.ownerDocument.defaultView.removeEventListener?.('scroll', scrolled, true);
    shown?.end();
    canvas.style.cursor = '';
    canvas.ownerDocument.defaultView.removeEventListener?.('blur', cancel);
    for (const { ghost } of previews) ghost?.remove();
    (hold ?? size)?.letGo();
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    return true;
  }

  /** The page after a drop in an article, drawn out of sight. @param {Press} active */
  const rehearse = (active) => active.shown ??= rehearsal(canvas, () => { active.room?.forget(); active.frame.later(); });
  /** It is the longest work of a drag, so it is done before the hand moves. @param {Press} active */
  function prepare(active) {
    if (press === active && !active.hold && current()) rehearse(active).after(active.context, []);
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
      state = dir ? startResize(section, frame, id, pulledBy(section, frame, id, dir), point, grid, { derived })
        : startDrag(section, frame, ids, point, grid, { derived });
    }
    const previews = [];
    if (state) {
      const members = 'members' in state ? state.members : [{ id, ghost: state.ghost }];
      for (const member of members) {
        const node = member.id === id ? block : selectionFocusTarget(canvas, member.id, null);
        if (!node) { state = null; break; }
        previews.push({ node, home: member.ghost, offset: measurement.offset(node, member.ghost), ghost: null });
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
      from: { x: ev.clientX, y: ev.clientY, page: canvas.ownerDocument.defaultView.scrollY ?? 0 },
      dragged: false, at: ev,
      frame: onceAFrame(canvas.ownerDocument.defaultView, follow) };
    canvas.ownerDocument.defaultView.addEventListener?.('scroll', scrolled, true);
    canvas.ownerDocument.defaultView.addEventListener?.('blur', cancel);
    if (state && flow && glides(canvas.ownerDocument)) {
      const active = press;
      canvas.ownerDocument.defaultView.setTimeout?.(() => prepare(active), RESTS);
    }
    ev.preventDefault();
    return true;
  }

  /** The press `ev` belongs to, with its newest pointer. */
  function track(/** @type {PointerEvent} */ ev) {
    const active = current();
    if (!active || ev.pointerId !== active.id) return null;
    active.at = ev;
    // It is the hand that lifts a block: a page that scrolls under a press does not.
    const { x, y } = active.from;
    active.dragged ||= Math.hypot(ev.clientX - x, ev.clientY - y) >= THRESHOLD;
    return active;
  }

  /** What the newest pointer asks for. @param {Press} active */
  function aim(active) {
    const { state, measurement, origin, at } = active, point = measurement.point(at);
    if (active.flow) {
      active.slot = active.context.flow === false ? undefined : articleTarget(canvas, active, at, point);
      if (active.slot) return;
      point.y = origin.y;
      if (Math.abs(point.x - origin.x) < MOTION.sideways) point.x = origin.x;
    }
    active.state = 'dir' in state ? updateResize(state, point)
      : updateDrag(state, measurement.steps(state, point));
  }

  /** Follows the hand. @param {Press} active */
  function take(active) {
    const { state, previews, at, from } = active;
    if (!state || 'dir' in state) return;
    // What the page has scrolled since the press counts as carrying, for the picture in the hand too.
    if (!active.hold) from.y -= (canvas.ownerDocument.defaultView.scrollY ?? 0) - from.page;
    active.hold ??= holdBlocks(canvas, previews.map(({ node }) => node), state.copy === true,
      active.flow && glides(canvas.ownerDocument));
    active.hold.follow(at.clientX - from.x, at.clientY - from.y, at.shiftKey);
  }

  /** Works out where the drop goes and draws it. @param {Press} active */
  function draw(active) {
    if (active.flow || active.drawn) take(active);
    if (active.flow && active.hold && !active.room && glides(canvas.ownerDocument)) {
      const shown = rehearse(active);
      active.room = holdRoom(canvas, active,
        // Not once it is let go: what is drawn out of sight is gone then.
        (ops) => press === active ? shown.after(active.context, ops) : null);
      active.hold.keep(active.room);
    }
    aim(active);
    const { state, previews, flow } = active, { colStart } = active.measurement.grid;
    const all = 'members' in state ? state.members : [state], boxes = all.map(({ ghost }) => ghost);
    // A free drop closes the rows it leaves, and a row is as tall as what stands in it: the box is where it will land.
    if ('dir' in state) active.proposal = pulled(active.context, state);
    else if (!flow) {
      active.shown ??= rehearsal(canvas, active.frame.later);
      active.proposal = active.shown.propose(active.context, state);
    }
    const slot = active.slot ? active.measurement.offset(active.slot.node, boxes[0]) : null;
    // To the side in an article: to the column it will stand in.
    const sides = flow ? all.map(({ target }, i) => colStart[target[1] - 1] - previews[i].home.x) : [];
    if (flow && !slot) boxes.forEach((box, i) => { boxes[i] = { ...box, x: previews[i].home.x + sides[i] }; });
    showGhosts(canvas, previews, boxes, active.proposal?.boxes, slot, 'dir' in state ? 'dashed'
      : flow ? 'line' : 'frame');
    canvas.style.cursor = active.proposal?.why ? 'not-allowed' : '';
    if ('dir' in state) pullSize(canvas, active);
    if (flow) {
      const stays = !inWindow(active) || (!active.slot && staysPut(active));
      active.room?.open(stays || !active.slot ? null : active.slot.index);
      // The open place says it. A line stands only where a block goes to the side.
      landingLine(active, stays || !!(active.room && active.slot), sides);
    }
    else if (!('dir' in state) && !inWindow(active)) {
      previews.forEach(({ ghost }) => { ghost.style.visibility = 'hidden'; });
    }
    active.drawn = true;
  }

  function follow() {
    const active = current();
    if (active?.dragged && active.state) draw(active);
  }
  function scrolled() { if (press?.drawn) press.frame.later(); }
  const nearEdge = edgeScroll(canvas, () => press?.dragged && press.state ? press.at : null);

  canvas.addEventListener('pointermove', (ev) => {
    const active = track(ev);
    if (!active?.dragged) return;
    // Another button of the mouse, or none: it goes home.
    if (ev.pointerType === 'mouse' && ev.buttons !== 1) { cancel(); return; }
    // Taking it up is work enough for one frame. In an article the block is in the hand at once, and where it lands is
    // found in the next. Elsewhere the frame comes at once, and the block right after.
    const { hold, flow, drawn } = active;
    if (flow || drawn) take(active);
    if (flow && hold !== active.hold) active.frame.later(); else active.frame.now();
    if (!active.state || 'dir' in active.state) return;
    if (!active.hold) active.frame.later();
    nearEdge();
  });
  canvas.addEventListener('pointerup', (ev) => {
    const active = track(ev);
    if (!active) return;
    const { dragged, blockId } = active;
    // A resize still follows the pointer.
    if (dragged && active.state && (!active.drawn || 'dir' in active.state)) draw(active);
    const { state } = active, held = active.hold ?? active.size;
    // The size of a block is kept wherever it is let go.
    if (dragged && state && !('dir' in state) && !inWindow(active)) { cancel(); return; }
    active.hold = active.size = undefined;
    cancel();
    if (!dragged) {
      if (!state || 'members' in state) {
        // By mouse the page stays where it is: what was pressed is in sight.
        host.click?.(blockId, ev.pointerType === 'mouse');
      }
      return;
    }
    const store = () => storeDrop(active, host.commit);
    if (held) held.letGo(store, () => !host.context(blockId)); else store();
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
