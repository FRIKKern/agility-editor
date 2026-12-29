// A heading's link target that an older page has and nobody could set today: another heading has it too, it is the
// page's own, or its shape is wrong. A step that changes it keeps which headings shared it, and only that step's own
// Undo or Redo puts it back. One that has taken the target since is a new conflict, and is refused.
import { anchorIssue, anchorOf } from '../model/heading-anchor.js';
import { OpRefused } from './place.js';

/** A step's list of headings, copied. One that storage has damaged gives no permission.
 * @param {unknown} list @returns {string[] | undefined} */
export const sharedIds = (list) =>
  Array.isArray(list) && list.every((id) => typeof id === 'string') ? [...list] : undefined;

/** @param {any} page with the heading's new target in it @param {string} id the heading @param {unknown} now its target
 * @param {unknown} was the one before
 * @param {{ shared?: string[] } | false} kept what the step that replaced `now` keeps, when this takes that step back
 * @returns {string[] | undefined} the headings that share `was`, when only Undo can bring that back */
export function anchorStep({ id: own, blocks }, id, now, was, kept) {
  const refused = (/** @type {unknown} */ target) => typeof target === 'string' && anchorIssue(target, blocks, own, id);
  // Also those whose target has a wrong shape, which headingTargets leaves out.
  const sharing = (/** @type {unknown} */ target) => blocks.filter((/** @type {any} */ other) =>
    other.type === 'heading' && other.id !== id && anchorOf(other) === target)
    .map((/** @type {any} */ other) => other.id);
  if (refused(now) && !(kept && sharing(now).every((/** @type {string} */ other) => kept.shared?.includes(other))))
    throw new OpRefused('anchor', 'link target is taken');
  return refused(was) ? sharing(was) : undefined;
}
