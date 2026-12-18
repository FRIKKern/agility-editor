// The section walk for outline.js: content blocks in authored or a frame's visual order, read through the caller's
// one reader (outline-read.js). Sections are walked with a stack of their own, so no nesting depth overflows, and a
// section met inside itself is skipped rather than walked again.
import { bandOrder, call, gridArea, isObject, newMap, push, saved } from './outline-read.js';

/** @typedef {import('./outline-read.js').Read} Read */
/** @typedef {{ block: any, sectionId: any }} Location */
const { mapGet, mapSet, mapHas, mapDelete } = saved;

/** A container's blocks in visual order for frame `name`. @param {Read} read @param {unknown} container
 * @param {unknown} name @returns {any[]} */
function visualBlocks(read, container, name) {
  const blocks = read.list(read.field(container, 'blocks')) ?? [], layout = read.field(container, 'layout');
  const frames = read.field(layout, 'mode') === 'place' ? read.field(layout, 'frames') : undefined;
  if (!frames) return blocks;
  const available = read.values(frames);
  let ref;
  for (let i = 0; ref === undefined && i < available.length; i++) {
    if (read.field(available[i], 'ref') === true) ref = available[i];
  }
  const named = typeof name === 'string' ? read.field(frames, name) : undefined;
  const active = named ?? ref ?? (available.length > 0 ? available[0] : undefined);
  // The compact suggestion stacks the reference's visual order.
  const own = read.field(active, 'places'), pinned = isObject(own) && read.list(own) === null;
  const places = pinned ? own : read.field(ref, 'places');
  if (!places) return blocks;

  /** @type {import('./outline-read.js').Placed[]} */ const placed = [];
  /** @type {any[]} */ const unplaced = [], out = [];
  const byId = newMap();
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i], id = read.field(block, 'id');
    const area = typeof id === 'string' ? gridArea(read, read.field(read.field(places, id), 'area')) : null;
    if (area === null) {
      push(unplaced, block);
      continue;
    }
    push(placed, [id, area]);
    call(mapSet, byId, [id, block]);
  }
  const order = bandOrder(placed);
  for (let i = 0; i < order.length; i++) push(out, call(mapGet, byId, [order[i][0]]));
  for (let i = 0; i < unplaced.length; i++) push(out, unplaced[i]);
  return out;
}

/** Content blocks in order, sections walked with a stack of their own, so no depth overflows and a section met
 * inside itself is skipped. @param {Read} read @param {unknown} doc @param {unknown} opts @param {boolean} visual
 * @returns {Location[]} */
export function blockLocations(read, doc, opts, visual) {
  /** @type {Location[]} */ const locations = [];
  /** @type {{ container: unknown, sectionId: any, blocks: any[], at: number }[]} */ const stack = [];
  const open = newMap(), frame = read.field(opts, 'frame');
  /** @param {unknown} container @param {unknown} sectionId */
  const walk = (container, sectionId) => {
    const enter = (/** @type {unknown} */ c, /** @type {unknown} */ id) => {
      if (call(mapHas, open, [c])) return;
      if (isObject(c)) call(mapSet, open, [c, true]);
      const blocks = visual ? visualBlocks(read, c, frame) : read.list(read.field(c, 'blocks')) ?? [];
      push(stack, { container: c, sectionId: id, blocks, at: 0 });
    };
    enter(container, sectionId);
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top.at >= top.blocks.length) {
        stack.length -= 1;
        call(mapDelete, open, [top.container]);
        continue;
      }
      const block = top.blocks[top.at++];
      if (read.field(block, 'type') === 'section') enter(block, read.field(block, 'id'));
      else push(locations, { block, sectionId: top.sectionId });
    }
  };
  const sections = read.field(doc, 'sections');
  if (sections) {
    const list = read.list(sections) ?? [];
    for (let i = 0; i < list.length; i++) walk(list[i], read.field(list[i], 'id'));
  } else if (doc) {
    const id = read.field(doc, 'id');
    walk(doc, read.field(doc, 'type') === 'section' && typeof id === 'string' ? id : null);
  }
  return locations;
}

/** @param {Read} read @param {unknown} doc @param {unknown} opts */
export const ordered = (read, doc, opts) => blockLocations(read, doc, opts, read.field(opts, 'order') === 'visual');
