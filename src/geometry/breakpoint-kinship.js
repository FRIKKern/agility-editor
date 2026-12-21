// Aspect-ratio kinship among packed Tier-1 frames (breakpoint-pack.js), and each frame's own fit issues. Frames are
// read as own data through the module's or the copy's own keys, with built-ins taken at load. Each box walked and
// each pair of boxes compared is charged to the call's budget, so a long list stops the call, never hangs it.
import {
  abs, at, charge, isObject, listAt, listCopy, mapGetValue, mapSetValue, max, min, newMap, num, push,
} from './breakpoint-pack-read.js';
import { readingOrder as visualReadingOrder } from './derive.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Finding & { viewportId: string, blockId?: string, delta?: number }} Issue */
/** @typedef {import('./breakpoint-pack-read.js').Reads} Reads */

export const ASPECT_KINSHIP = Object.freeze({
  wide: Object.freeze(['web-1280', 'tui-160x48']),
  sheet: Object.freeze(['email-600', 'web-768']),
  compact: Object.freeze(['web-360', 'email-375', 'tui-80x24']),
});
const GROUPS = Object.freeze(Object.entries(ASPECT_KINSHIP));

/** A viewport id for a message; what is no string is never coerced. @param {unknown} id */
const named = (id) => (typeof id === 'string' ? id : 'the reference');
const EPSILON = 1e-7; // Fractional track boundaries in pixels.

/** @param {string} viewportId @param {unknown} bounds @param {unknown} boxes */
export function frameIssues(viewportId, bounds, boxes) {
  /** @type {Issue[]} */ const issues = [];
  const list = listAt(boxes), bx = num(bounds, 'x'), by = num(bounds, 'y'), bw = num(bounds, 'width');
  const bh = at(bounds, 'height');
  for (let index = 0; index < list.length; index++) {
    const box = list[index], x = num(box, 'x'), y = num(box, 'y'), width = num(box, 'width');
    const requiredWidth = num(box, 'requiredWidth'), touch = num(box, 'touch');
    const add = (/** @type {string} */ code, /** @type {string} */ message, /** @type {number} */ delta) => push(issues,
      { code, message, delta, viewportId, blockId: /** @type {string} */ (at(box, 'id')), path: `boxes[${index}]` });
    const overflow = max(bx - x, x + max(width, requiredWidth) - (bx + bw), requiredWidth - width);
    if (overflow > EPSILON) add('horizontal-overflow', 'box or text exceeds its horizontal bounds', overflow);
    const minWidth = max(touch, min(bw, requiredWidth));
    if (at(box, 'collapsedSpan') || width <= EPSILON || width + EPSILON < minWidth) {
      add('column-starvation', 'allocated tracks are too narrow', max(0, minWidth - width));
    }
    const spill = max(by - y, num(box, 'requiredHeight') - num(box, 'height'),
      bh === null ? 0 : y + num(box, 'height') - (by + num(bounds, 'height')));
    if (spill > EPSILON) add('vertical-spill', 'box or text exceeds its vertical bounds', spill);
  }
  return issues;
}

/** @param {unknown} box @returns {[string, Area]} */
const placed = (box) => {
  const x = num(box, 'x'), y = num(box, 'y');
  return [/** @type {string} */ (at(box, 'id')), [y, x, y + num(box, 'height'), x + num(box, 'width')]];
};

/** @param {Area} a @param {Area} b */
function relation(a, b) {
  if (a[2] <= b[0] + EPSILON) return 'above';
  if (b[2] <= a[0] + EPSILON) return 'below';
  if (a[3] <= b[1] + EPSILON) return 'left';
  if (b[3] <= a[1] + EPSILON) return 'right';
  return 'overlap';
}

/** @param {unknown} reference @param {unknown} peer @param {string} group @param {Reads} reads */
function sameStructure(reference, peer, group, reads) {
  const mine = listAt(at(reference, 'boxes')), theirs = listAt(at(peer, 'boxes'));
  const mineWidth = num(at(reference, 'bounds'), 'width'), theirWidth = num(at(peer, 'bounds'), 'width');
  if (mine.length !== theirs.length) return false;
  charge(reads, mine.length + mine.length * (mine.length - 1) / 2, 0);
  const slack = group === 'wide' ? 1 / num(reference, 'cols') + 1 / num(peer, 'cols') : 0;
  /** @type {[string, Area][]} */ const first = [], second = [];
  for (let i = 0; i < mine.length; i++) {
    if (at(mine[i], 'id') !== at(theirs[i], 'id')) return false;
    const share = num(mine[i], 'width') / mineWidth - num(theirs[i], 'width') / theirWidth;
    if (abs(share) > slack + EPSILON) return false;
    push(first, placed(mine[i]));
    push(second, placed(theirs[i]));
  }
  const want = visualReadingOrder(first), got = visualReadingOrder(second);
  for (let i = 0; i < want.length; i++) if (at(want[i], 0) !== at(at(got, i), 0)) return false;
  for (let i = 0; i < first.length; i++) {
    for (let j = i + 1; j < first.length; j++) {
      if (relation(first[i][1], first[j][1]) !== relation(second[i][1], second[j][1])) return false;
    }
  }
  return true;
}

/** @param {readonly unknown[]} frames packed by this module, or copied @param {Reads} reads this call's budget */
export function kinship(frames, reads) {
  charge(reads, frames.length, 0);
  const byId = newMap();
  for (let i = 0; i < frames.length; i++) mapSetValue(byId, at(at(frames[i], 'viewport'), 'id'), frames[i]);
  /** @type {{ id: string, members: string[], issues: Issue[], ok: boolean }[]} */ const groups = [];
  for (let g = 0; g < GROUPS.length; g++) {
    const id = GROUPS[g][0], members = GROUPS[g][1], reference = mapGetValue(byId, members[0]);
    /** @type {Issue[]} */ const issues = [];
    for (let m = 0; m < members.length; m++) {
      const viewportId = members[m], frame = mapGetValue(byId, viewportId), path = `kinship.${id}.${viewportId}`;
      if (!isObject(frame)) {
        push(issues, { code: 'missing-viewport', path, viewportId, message: 'kinship needs this viewport' });
      } else {
        charge(reads, listAt(at(frame, 'boxes')).length, 0);
        const found = frameIssues(viewportId, at(frame, 'bounds'), at(frame, 'boxes'));
        for (let i = 0; i < found.length; i++) push(issues, found[i]);
        if (reference && frame !== reference && !sameStructure(reference, frame, id, reads)) {
          push(issues, { code: 'kinship-divergence', path, viewportId, message:
            `block order, width or placement differs from ${named(at(at(reference, 'viewport'), 'id'))}` });
        }
      }
    }
    push(groups, { id, members: /** @type {string[]} */ (listCopy(members)), issues, ok: issues.length === 0 });
  }
  return groups;
}
