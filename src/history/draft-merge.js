// The draft side of the two-client trace merge (M6): what trace-merge.js needs to know about page drafts.
// - `unrelate` names a relation by its index in the client's own view. The merge removes that relation by value, so
//   two clients that both remove the first relation remove it once and leave the next one alone.
// - A replaced place, pin, variant or site styles comes back as an op that writes it as it stood right after it was
//   applied. When the frame is derived by the end of the merge, a place restore carries that moment's boxes, so it
//   can pin the frame.

import { isPinned } from '../model/place.js';
import { OpRefused } from '../ops/place.js';
import { mergeTraces, sortKeys } from './trace-merge.js';

/** @typedef {{ _rev: string, sections: import('../model/types.js').Section[] }} Draft */
/** @typedef {import('./trace-merge.js').Op} Op */

const isObject = (/** @type {unknown} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** @param {Record<string, any> | undefined} record @param {string} key */
const own = (record, key) => isObject(record) && Object.hasOwn(record, key) ? record[key] : undefined;
const bytes = (/** @type {unknown} */ value) => JSON.stringify(sortKeys(value));

/** @param {Draft} draft @param {unknown} id */
const sectionOf = (draft, id) => draft.sections.find((section) => section.id === id);
/** @param {Draft} draft @param {Op} op @returns {unknown[] | undefined} */
const relationsOf = (draft, op) => {
  const list = sectionOf(draft, op.section)?.layout?.relations;
  return Array.isArray(list) ? list : undefined;
};

/** @type {import('./trace-merge.js').Domain<Draft>} */
const DRAFT = {
  intent(view, op) {
    if (op.op !== 'unrelate') return undefined;
    const list = relationsOf(view, op);
    return list && Number.isInteger(op.index) && op.index >= 0 && op.index < list.length
      ? bytes(list[op.index]) : undefined;
  },

  rewrite(doc, op, intent) {
    if (op.op !== 'unrelate') return op;
    if (typeof intent !== 'string') throw new OpRefused('index', `${op.index} named no relation in its own view`);
    const index = (relationsOf(doc, op) ?? []).findIndex((relation) => bytes(relation) === intent);
    return index < 0 ? null : { ...op, index };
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
      return { op: op.op, section: op.section, frame: op.frame, pin: structuredClone(frame?.pin ?? null),
        places: frame?.pin ? places : null };
    }
    const place = own(places, op.id);
    if (!place) return null;
    return { op: op.op, section: op.section, frame: op.frame, id: op.id, area: place.area, z: place.z ?? null,
      focal: place.focal ?? null, ...(!isPinned(own(now.layout.frames, op.frame)) && { derived: places }) };
  },
};

/**
 * mergeTraces over page drafts. `step(draft, op)` applies one user op and refuses one that leaves an invalid draft.
 * @param {Draft} base @param {unknown} traces @param {(draft: Draft, op: Op) => Draft} step
 */
export function mergeDraftTraces(base, traces, step) {
  return mergeTraces(base, traces, step, DRAFT);
}
