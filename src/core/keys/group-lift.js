import { isPinned } from '../../model/place.js';
import { applyOp } from '../../ops/place.js';
import { groupBounds, planGroupMove } from '../selection.js';

/** @typedef {import('../../model/types.js').Section} Section */
/** @typedef {import('../../model/types.js').Place} Place */
/** @typedef {import('../../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {ReturnType<typeof import('../../history/stack.js').createStack>} History */
/** @typedef {import('../../history/stack.js').Step} Step */
/** @typedef {{ frame: string, ids: readonly string[] }} Target */
/** @typedef {{ key: string, shiftKey?: boolean, metaKey?: boolean, ctrlKey?: boolean, altKey?: boolean }} Key */
/** @typedef {(section: Section, frame: string) => Record<string, Place> | null | undefined} Boxes */
/** @typedef {{ derived?: Record<string, Place> }} FrameOptions */
/** @typedef {[number, number]} Delta */
/** @typedef {{ section: Section, ops: PlaceOp[], signal: 'lift' | 'drop' | 'cancel' | null,
 *   steps: Step[], handled: boolean }} Press */

/** @type {Record<string, Delta>} */
const STEP = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };

/** Resolves frame boxes and rejects an unusable area anywhere in the selection. */
function frameOptions(/** @type {Section} */ section, /** @type {Target | null} */ target, /** @type {Boxes} */ boxes) {
  if (!Array.isArray(target?.ids) || !target.ids.length) return null;
  const frame = section?.layout?.frames?.[target.frame];
  if (!frame || !Number.isInteger(frame.cols) || frame.cols < 1) return null;
  const derived = isPinned(frame) ? undefined : boxes?.(section, target.frame) ?? undefined;
  const places = frame.places ?? derived;
  for (const id of target.ids) {
    const area = places?.[id]?.area;
    if (!Array.isArray(area) || area.length !== 4) return null;
    const [top, left, bottom, right] = area;
    if (![top, left, bottom, right].every(Number.isInteger) || top < 1 || left < 1 || bottom <= top ||
      right <= left || right > frame.cols + 1) return null;
  }
  return { derived };
}

/** One arrow's Seam 2 batch. The union hits a wall as a unit, preserving all offsets and sizes.
 * @param {Section} section @param {Target | null} target @param {Key} ev @param {Boxes} [boxes]
 * @returns {PlaceOp[]}
 */
export function groupPlaceOps(section, target, ev, boxes) {
  if (!Object.hasOwn(STEP, ev.key)) return [];
  const options = frameOptions(section, target, boxes);
  return options ? planGroupMove(section, target.frame, target.ids, STEP[ev.key], options) : [];
}

/** @param {Section} section @param {Partial<Omit<Press, 'section'>>} [options] @returns {Press} */
function result(section, { ops = [], signal = null, steps = [], handled = true } = {}) {
  return { section, ops, signal, steps, handled };
}

/** Keyboard model for one editor. Use the returned section for the next key.
 * While lifted, the captured selection owns the arrows until drop or cancel.
 * @param {{ history: History, apply?: typeof applyOp, boxes?: Boxes }} fx
 */
export function createGroupKeyLift({ history, apply = applyOp, boxes }) {
  /** @type {{ before: Section, target: Target, options: FrameOptions, delta: Delta } | null} */ let lift = null;

  /** @param {Section} section @param {Target} target @param {PlaceOp[]} ops @param {Press['signal']} [signal] */
  function commit(section, target, ops, signal = null) {
    if (!ops.length) return result(section, { signal });
    const selection = { section: section.id, ids: [...target.ids] };
    const { section: next, step } = history.gesture(section, 'Moved selected blocks', ops, {
      before: selection, after: selection,
    });
    return result(next, { ops, signal, steps: step ? [step] : [] });
  }

  return {
    /** @param {Section} section @param {Target | null} target @param {Key} ev @returns {Press} */
    press(section, target, ev) {
      const arrow = Object.hasOwn(STEP, ev.key);
      const modified = ev.altKey || ev.ctrlKey || ev.metaKey;
      const plain = !modified && !ev.shiftKey;
      if (lift) {
        const { before, target: held, options, delta } = lift;
        if (section?.id !== before.id) return result(section, { handled: false });
        if (plain && ev.key === 'Escape') {
          lift = null;
          return result(before, { signal: 'cancel' });
        }
        if (history.isOpen()) return result(section, { handled: false });
        if (plain && (ev.key === ' ' || ev.key === 'Enter')) {
          const ops = planGroupMove(before, held.frame, held.ids, delta, options);
          const dropped = commit(before, held, ops, 'drop');
          lift = null;
          return dropped;
        }
        if (arrow && !modified) {
          const ops = groupPlaceOps(section, held, ev, () => options.derived);
          if (!ops.length) return result(section);
          let preview = section;
          for (const op of ops) preview = apply(preview, op).section;
          const [rows, cols] = STEP[ev.key];
          delta[0] += rows;
          delta[1] += cols;
          return result(preview, { ops });
        }
        return result(section, { handled: false });
      }

      if (!target || history.isOpen()) return result(section, { handled: false });
      if (arrow && !modified) return commit(section, target, groupPlaceOps(section, target, ev, boxes));
      if (plain && ev.key === ' ') {
        const options = frameOptions(section, target, boxes);
        if (options && groupBounds(section, target.frame, target.ids, options)) {
          lift = {
            before: section,
            target: { frame: target.frame, ids: [...new Set(target.ids)] },
            options: structuredClone(options),
            delta: [0, 0],
          };
          return result(section, { signal: 'lift' });
        }
      }
      return result(section, { handled: false });
    },
    lifted: () => lift ? { frame: lift.target.frame, ids: [...lift.target.ids] } : null,
  };
}
