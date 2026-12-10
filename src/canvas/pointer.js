import { blockName } from '../model/block-name.js';
import { snapshot } from '../geometry/snapshot.js';
import { areaOf, dropOp } from '../core/gesture/drop.js';
import { dropGroupOps, startGroupMove, updateGroupMove } from '../core/gesture/group-move.js';
import { startMove, updateMove } from '../core/gesture/move.js';
import { startResize, updateResize } from '../core/gesture/resize.js';
import { liveBlock, resolvePlaces, selectionFocusTarget } from './grid.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {import('../core/gesture/move.js').MoveState | import('../core/gesture/resize.js').ResizeState
 *   | NonNullable<ReturnType<typeof startGroupMove>>} State */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ section: Section, frame: string, epoch: number, ids: string[], selGen: number,
 *   fields?: FieldTitles }} Context */
/** @typedef {NonNullable<ReturnType<typeof dropOp>>} PlaceOp */
/** @typedef {(ops: PlaceOp | PlaceOp[], label: string) => void} Commit */
/** @typedef {Pick<PointerEvent, 'clientX' | 'clientY' | 'shiftKey' | 'altKey'>} Point */

const HANDLE = '[data-resize]';
const WIDTH = '[data-resize="e"]';
const THRESHOLD = 4;
const WIDTH_STEP = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity };

function derivedPlaces(/** @type {Section} */ section, /** @type {string} */ frame) {
  return section.layout.frames[frame].places ? undefined : resolvePlaces(section, frame);
}

const pixels = (/** @type {string} */ s) => Number.parseFloat(s) || 0;
const tracks = (/** @type {string} */ s) => s.trim().split(/\s+/).filter((v) => v.endsWith('px')).map(pixels);

/** Read the rendered grid, including its inset. Client coordinates are relative to the current grid origin. */
export function measureGrid(/** @type {HTMLElement} */ canvas) {
  const css = canvas.ownerDocument.defaultView.getComputedStyle(canvas);
  const cols = tracks(css.gridTemplateColumns), rows = tracks(css.gridTemplateRows);
  if (cols.length !== Number(canvas.dataset.cols) || !rows.length) return null;
  const borderX = pixels(css.borderLeftWidth), borderY = pixels(css.borderTopWidth);
  const insetX = pixels(css.paddingLeft), insetY = pixels(css.paddingTop);
  const grid = snapshot({ left: 0, cols, rows, columnGap: pixels(css.columnGap), rowGap: pixels(css.rowGap) });
  if (!cols.length || grid.pitch <= 0) return null;
  return {
    grid,
    point(/** @type {Point} */ ev) {
      const { left, top } = canvas.getBoundingClientRect();
      return { x: ev.clientX - left - borderX - insetX, y: ev.clientY - top - borderY - insetY,
        shift: ev.shiftKey, alt: ev.altKey };
    },
    offset(/** @type {HTMLElement} */ block, /** @type {Box} */ home) {
      const origin = canvas.getBoundingClientRect(), rect = block.getBoundingClientRect();
      return { x: rect.left - origin.left - borderX - home.x, y: rect.top - origin.top - borderY - home.y,
        width: rect.width - home.width, height: rect.height - home.height };
    },
  };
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
  const end = Math.max(c0 + 1, Math.min(section.layout.frames[frame].cols + 1, c1 + WIDTH_STEP[ev.key]));
  const op = dropOp({ sid: section.id, frame, id, orig, target: [r0, c0, r1, end], derived });
  if (op) {
    const name = blockName(section.blocks.find((item) => item.id === id), undefined, fields);
    commit(op, `Resized ${name}`);
  }
}

/** @typedef {NonNullable<ReturnType<typeof measureGrid>>} Measurement */
/** @typedef {{ offset: Box, ghost: HTMLElement | null }} Preview */
/**
 * @typedef {{ id: number, blockId: string, block: HTMLElement, context: Context, state: State | null,
 *   measurement: Measurement | null, origin: { x: number, y: number }, previews: Preview[], dragged: boolean }} Press
 * @param {HTMLElement} canvas
 * @param {{ context: (id: string) => Context | null, commit: Commit, click?: (id: string) => void }} host
 */
export function createPointer(canvas, host) {
  /** @type {Press | null} */ let press = null;

  function cancel() {
    if (!press) return false;
    const { id, previews } = press;
    press = null;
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
      state = group ? startGroupMove(section, frame, ids, point, grid, { derived })
        : dir ? startResize(section, frame, id, dir, point, grid, { derived })
          : startMove(section, frame, id, point, grid, { derived });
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
    press = { id: ev.pointerId, blockId: id, block, context, state, previews, measurement, origin, dragged: false };
    ev.preventDefault();
    return true;
  }

  function track(/** @type {PointerEvent} */ ev) {
    const active = current();
    if (!active || ev.pointerId !== active.id) return null;
    const { state, measurement, origin } = active;
    const point = state ? measurement.point(ev) : { x: ev.clientX, y: ev.clientY };
    active.dragged ||= Math.hypot(point.x - origin.x, point.y - origin.y) >= THRESHOLD;
    if (state && active.dragged) {
      active.state = 'members' in state ? updateGroupMove(state, point)
        : 'dir' in state ? updateResize(state, point) : updateMove(state, point);
    }
    return active;
  }

  canvas.addEventListener('pointermove', (ev) => {
    const active = track(ev);
    if (!active?.dragged || !active.state) return;
    const { state, previews } = active;
    const boxes = 'members' in state ? state.members.map(({ ghost }) => ghost) : [state.ghost];
    previews.forEach((preview, i) => {
      if (!preview.ghost) {
        const ghost = canvas.ownerDocument.createElement('div');
        ghost.dataset.slot = 'agility-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        preview.ghost = ghost;
        canvas.append(ghost);
      }
      paintGhost(preview.ghost, boxes[i], preview.offset);
    });
  });
  canvas.addEventListener('pointerup', (ev) => {
    const active = track(ev);
    if (!active) return;
    const { state, dragged, blockId, context: { section, fields } } = active;
    cancel();
    if (!dragged) {
      if (!state || 'members' in state) host.click?.(blockId);
      return;
    }
    if (!state) return;
    if ('members' in state) {
      const ops = dropGroupOps(state);
      if (ops.length) host.commit(ops, 'Moved selected blocks');
    } else {
      const op = dropOp(state);
      if (op) {
        const name = blockName(section.blocks.find((item) => item.id === op.id), undefined, fields);
        host.commit(op, `${'dir' in state ? 'Resized' : 'Moved'} ${name}`);
      }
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
