// The draft side of the two-client trace merge (M6): what trace-merge.js needs to know about page drafts.
// - Every relation in a merge has an identity: one for each relation of the base and one for each relate. `unrelate`
//   names a relation by its index in the client's own view, and the merge removes that relation, so two clients that
//   both remove the first relation remove it once and leave the next one alone.
// - `relate` with `at` names a place in the client's own view. The merge puts the relation after the nearest relation
//   that stood before it there and still stands (at the start when none does), so another client's relate or
//   unrelate neither moves it past its neighbour nor leaves `at` out of range. Equal relations stay apart, since
//   each has its own identity. A relate without `at` still appends.
// - A replaced place, pin, variant or site styles comes back as an op that writes it as it stood right after it was
//   applied. When the frame is derived by the end of the merge, a place restore carries that moment's boxes, so it
//   can pin the frame. A replaced take-out (place, area null) comes back as one while its block still has a place.

import { isPinned } from '../model/place.js';
import { OpRefused } from '../ops/place.js';
import { mergeTraces } from './trace-merge.js';

/** @typedef {{ _rev: string, sections: import('../model/types.js').Section[] }} Draft */
/** @typedef {import('./trace-merge.js').Op} Op */
/** @typedef {Map<unknown, object[]>} Ids the identities of each section's relations, in list order */
/** @typedef {{ section: unknown, at: number, id?: object }} Change an insert of `id` at `at`, or a removal */

const isObject = (/** @type {unknown} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** @param {Record<string, any> | undefined} record @param {string} key */
const own = (record, key) => isObject(record) && Object.hasOwn(record, key) ? record[key] : undefined;

/** @param {Draft} draft @param {unknown} id */
const sectionOf = (draft, id) => draft.sections.find((section) => section.id === id);
const listOf = (/** @type {Draft} */ draft, /** @type {unknown} */ id) => {
  const list = sectionOf(draft, id)?.layout?.relations;
  return Array.isArray(list) ? list : undefined;
};
const inRange = (/** @type {unknown} */ n, /** @type {number} */ size) => Number.isInteger(n)
  && /** @type {number} */ (n) >= 0 && /** @type {number} */ (n) < size;

/**
 * Follows relation identities through the folds of one merge. trace-merge hands `intent` and `rewrite` each document
 * as the last step returned it: the base again at the start of a fold, the same object when an op did not run and a
 * new one when it did. Only relate and unrelate change a relation list (a remove whose block a relation names is
 * refused), so a new document is the last one with the last relate's or unrelate's change.
 * @param {Draft} base
 */
function relationIds(base) {
  /** @type {Ids} */
  const start = new Map(base.sections.map(({ id }) => [id, (listOf(base, id) ?? []).map(() => ({}))]));
  /** @type {{ doc: Draft, ids: Ids, change?: Change }} */ let last = { doc: base, ids: start };
  return {
    /** The identities of `doc`'s relations. @param {Draft} doc */
    see(doc) {
      let ids = doc === base ? start : last.ids;
      const { change } = last;
      if (doc !== base && doc !== last.doc && change) {
        const list = [...ids.get(change.section) ?? []];
        if (change.id) list.splice(change.at, 0, change.id);
        else list.splice(change.at, 1);
        ids = new Map(ids).set(change.section, list);
      }
      last = { doc, ids };
      return ids;
    },
    /** What the op about to run does to the relations of the document `see` was given. @param {Change} change */
    will(change) { last.change = change; },
  };
}

/** A relate at the place right after the nearest relation of `left` the merged draft still holds.
 * @param {object[]} ids @param {Op} op @param {object[]} left */
function relateAfter(ids, op, left) {
  for (let k = left.length - 1; k >= 0; k -= 1) {
    const at = ids.indexOf(left[k]);
    if (at >= 0) return { ...op, at: at + 1 };
  }
  return { ...op, at: 0 };
}

/** The draft domain for one merge from `base`. @param {Draft} base
 * @returns {import('./trace-merge.js').Domain<Draft>} */
const draftDomain = (base) => {
  const tracker = relationIds(base);
  return {
    intent(view, op) {
      const ids = tracker.see(view).get(op.section) ?? [];
      if (op.op === 'relate') {
        const id = {}, at = op.at ?? ids.length;
        if (!inRange(at, ids.length + 1)) return undefined;
        tracker.will({ section: op.section, at, id });
        return { id, left: ids.slice(0, at) };
      }
      if (op.op !== 'unrelate' || !inRange(op.index, ids.length)) return undefined;
      tracker.will({ section: op.section, at: op.index });
      return ids[op.index];
    },

    rewrite(doc, op, intent) {
      const ids = tracker.see(doc).get(op.section) ?? [];
      if (op.op === 'relate') {
        if (!isObject(intent)) throw new OpRefused('index', `${op.at} was not a place in its own relation list`);
        const { id, left } = /** @type {{ id: object, left: object[] }} */ (intent);
        const now = op.at === undefined ? op : relateAfter(ids, op, left);
        tracker.will({ section: op.section, at: now.at ?? ids.length, id });
        return now;
      }
      if (op.op !== 'unrelate') return op;
      if (!isObject(intent)) throw new OpRefused('index', `${op.index} named no relation in its own view`);
      const index = ids.indexOf(/** @type {object} */ (intent));
      if (index >= 0) tracker.will({ section: op.section, at: index });
      return index < 0 ? null : { ...op, index };
    },

    /** Whether `op`'s frame is derived in `doc`. @param {Draft} doc @param {Op} op */
    derived(doc, op) {
      const frame = own(sectionOf(doc, op.section)?.layout?.frames, op.frame);
      return isObject(frame) && !isPinned(frame);
    },

    restore(op, after, final) {
      const then = sectionOf(after, op.section), now = sectionOf(final, op.section);
      if (!then || !now) return null;
      if (op.op === 'set-section-variant') return { op: op.op, section: op.section, variant: then.variant ?? null };
      if (op.op === 'set-site-styles') {
        return { op: op.op, section: op.section, siteStyles: structuredClone(own(then, 'siteStyles') ?? null) };
      }
      if (op.op !== 'place' && op.op !== 'pin-frame') return structuredClone(op);
      const frame = own(then.layout.frames, op.frame);
      const present = new Set(now.blocks.map(({ id }) => id));
      const places = isObject(frame?.places)
        ? structuredClone(Object.fromEntries(Object.entries(frame.places).filter(([id]) => present.has(id)))) : null;
      if (op.op === 'pin-frame') {
        return { op: op.op, section: op.section, frame: op.frame, pin: structuredClone(frame?.pin ?? null), places };
      }
      // A take-out comes back as one while its block still has a place to take out. When it has none (it is gone, or
      // the frame is derived again), the merged draft already holds what the take-out left, so there is none to write.
      if (op.area === null) {
        const placed = present.has(op.id) && own(own(own(now.layout.frames, op.frame), 'places'), op.id);
        return placed ? { op: op.op, section: op.section, frame: op.frame, id: op.id, area: null } : null;
      }
      const place = own(places, op.id);
      if (!place) return null;
      return { op: op.op, section: op.section, frame: op.frame, id: op.id, area: place.area, z: place.z ?? null,
        focal: place.focal ?? null, ...(!isPinned(own(now.layout.frames, op.frame)) && { derived: places }) };
    },
  };
};

/**
 * mergeTraces over page drafts. `step(draft, op)` applies one user op and refuses one that leaves an invalid draft.
 * @param {Draft} base @param {unknown} traces @param {(draft: Draft, op: Op) => Draft} step
 */
export function mergeDraftTraces(base, traces, step) {
  return mergeTraces(base, traces, step, draftDomain(base));
}
