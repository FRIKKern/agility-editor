import { boundSlots } from '../model/bound-display.js';
import { anchorShapeIssue } from '../model/heading-anchor.js';
import { isDataRecord } from '../model/intent.js';
import { mayBeEmpty } from '../model/new-page.js';
import { validateSection } from '../model/place.js';
import { COLLECTION_FIELDS, boundCollectionEdit, sameData } from './collection-fields.js';
import { boundWith, oldField } from './old-words.js';
import { isActionHref, isImageSrc } from './patch-url.js';
import { swapped } from './picture-swap.js';
import { applyOp, isArrangeVerb, OpRefused } from './place.js';
import { anchorStep, sharedIds } from './undo-anchor.js';

export { isActionHref, isImageSrc };

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./place.js').ArrangeOp} ArrangeOp */
/** @typedef {{ op: 'patch-block', section?: string, id: string, set: Record<string, unknown> }} PatchBlockOp */
/** @typedef {{ type: string, shared?: string[], slots: Map<string, PropertyDescriptor | undefined> }} Restoration */

// A generated inverse can restore a missing required field or data that predates the edit rules.
// Keep those exceptions tied to the returned op, with the same public shape as any other patch.
/** @type {WeakMap<PatchBlockOp, Restoration>} */
const restorations = new WeakMap();

const nonblank = (value) => typeof value === 'string' && value.trim().length > 0;
const optional = (value) => typeof value === 'string';
const pixels = (value) => Number.isSafeInteger(value) && value > 0;
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => !Array.isArray(value) && isDataRecord(value);
const own = (value, key) => {
  const slot = Object.getOwnPropertyDescriptor(value, key);
  return slot && Object.hasOwn(slot, 'value') ? slot.value : undefined;
};

/** @param {object} value @param {PropertyKey} key @param {string} code */
function dataSlot(value, key, code) {
  const slot = Object.getOwnPropertyDescriptor(value, key);
  if (!slot?.enumerable || !Object.hasOwn(slot, 'value'))
    throw new OpRefused(code, 'expected enumerable own data properties');
  return slot;
}

/** @param {unknown} value @param {string} code @returns {[string, unknown][]} */
function entries(value, code) {
  if (!isRecord(value)) throw new OpRefused(code, 'expected a plain object');
  return Reflect.ownKeys(value).map((key) => {
    if (typeof key !== 'string') throw new OpRefused(code, 'expected string keys');
    return [key, dataSlot(value, key, code).value];
  });
}

/** @param {unknown} value */
const opData = (value) => Object.setPrototypeOf(Object.fromEntries(entries(value, 'op')), null);

/** @param {unknown} value @param {string} code @param {Set<unknown>} [ancestors] @returns {any} */
function copy(value, code, ancestors = new Set()) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'function' || typeof value === 'symbol') throw new OpRefused(code, 'expected data');
    return value;
  }
  if (ancestors.has(value)) throw new OpRefused(code, 'expected data without cycles');
  ancestors.add(value);
  let next;
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype || Reflect.ownKeys(value).length !== value.length + 1)
      throw new OpRefused(code, 'expected a dense array');
    next = [];
    for (let i = 0; i < value.length; i++) next.push(copy(dataSlot(value, i, code).value, code, ancestors));
  } else {
    next = Object.fromEntries(entries(value, code).map(([key, child]) => [key, copy(child, code, ancestors)]));
    if (Object.getPrototypeOf(value) === null) Object.setPrototypeOf(next, null);
  }
  ancestors.delete(value);
  return next;
}

/** @param {import('../model/types.js').Block} block */
export const actionTextKey = (block) => typeof block.text === 'string' ? 'text' : 'label';

function bodySlots(value, block) {
  if (!isRecord(value) || !nonblank(own(value, 'body'))) return false;
  const previous = own(block, 'slots');
  const stored = isRecord(previous) ? previous : {};
  const other = (record) => Object.keys(record).filter((key) => key !== 'body');
  const keys = other(stored);
  return keys.length === other(value).length &&
    keys.every((key) => Object.hasOwn(value, key) && sameData(own(stored, key), own(value, key)));
}

/** @type {Record<string, Record<string, (value: any, block: any) => boolean>>} */
const FIELDS = {
  ...COLLECTION_FIELDS,
  heading: {
    heading: nonblank, level: (v) => Number.isInteger(v) && v >= 1 && v <= 6, label: nonblank,
    anchor: (v) => nonblank(v) && !anchorShapeIssue(v),
  },
  paragraph: { text: nonblank, label: nonblank },
  figure: {
    alt: (v, block) => typeof v === 'string' && (nonblank(v) || own(block, 'decorative') === 'yes'),
    caption: (v) => typeof v === 'string',
    src: isImageSrc,
    width: pixels, height: pixels, // the picture's own size, for the edit that puts another one in
    label: nonblank,
  },
  action: { label: nonblank, text: nonblank, href: isActionHref },
  // A callout's or a quote's body is written where block-words.js reads it from; a title or attribution may be ''.
  callout: {
    title: optional, text: nonblank, content: nonblank, slots: bodySlots,
  },
  quote: { text: nonblank, content: nonblank, attribution: optional },
};

/** @param {unknown} op @returns {op is PatchBlockOp} */
export function isPatchBlockOp(op) {
  return isRecord(op) && own(op, 'op') === 'patch-block';
}

/** @param {unknown} request @returns {PatchBlockOp} */
export function patchBlockOp(request) {
  const { section, id, set } = opData(request);
  if (!nonblank(id)) throw new OpRefused('id', 'patch-block names one block id');
  if (section !== undefined && !nonblank(section)) throw new OpRefused('section', 'expected a section id');
  if (!entries(set, 'set').length) throw new OpRefused('set', 'patch-block needs at least one field');
  return { op: 'patch-block', ...(section !== undefined && { section }), id, set: copy(set, 'set') };
}

/** @param {Section} section */
function findings(section) {
  try {
    return validateSection(section);
  } catch {
    throw new OpRefused('section', 'expected a section that seam 1 can validate');
  }
}

/** @param {unknown} section @param {unknown} op @returns {{ section: Section, inverse: PatchBlockOp }} */
export function applyBlockPatch(section, op) {
  if (!isPatchBlockOp(op)) throw new OpRefused('op', 'expected a patch-block op');
  const { section: sectionId, id, set } = opData(op);
  if (!nonblank(id)) throw new OpRefused('id', 'patch-block names one block id');
  const changes = entries(set, 'set');
  if (!changes.length) throw new OpRefused('set', 'patch-block needs at least one field');
  if (!isRecord(section)) throw new OpRefused('section', 'expected a plain section');

  /** @type {Section} */
  const next = copy(section, 'section');
  if (sectionId !== undefined && (!nonblank(sectionId) || sectionId !== own(next, 'id')))
    throw new OpRefused('section', 'patch-block names a different section');
  const blocks = own(next, 'blocks');
  if (!Array.isArray(blocks) || !blocks.every(isRecord))
    throw new OpRefused('blocks', 'expected a list of block objects');
  const matches = blocks.filter((block) => own(block, 'id') === id);
  if (matches.length !== 1) throw new OpRefused('id', 'patch-block must name exactly one block in the section');
  const [block] = matches;
  const type = own(block, 'type');
  const kind = type === 'image' ? 'figure' : type;
  if (typeof kind !== 'string' || !Object.hasOwn(FIELDS, kind))
    throw new OpRefused('type', 'patch-block does not support this block type');

  const names = changes.map(([field]) => field), changedKeys = names.map((field) => boundWith(kind, field));
  const editable = /** @type {Block} */ (block);
  if (boundSlots(editable, changedKeys).size || boundCollectionEdit(editable, changedKeys))
    throw new OpRefused('binding', 'unbind the block before editing its bound fields');

  const key = (finding) => `${finding.code} ${finding.path}`;
  const before = new Set(findings(next).map(key));
  /** @type {PatchBlockOp} */
  const inverse = { op: 'patch-block', ...(sectionId !== undefined && { section: sectionId }), id, set: {} };
  const restore = restorations.get(op);
  const saved = restore?.type === type ? restore.slots : undefined;
  /** @type {Restoration['slots']} */
  const slots = new Map();
  const swap = swapped(block, changes);
  // The words an author may take away without putting others there: the editor draws "Title" or "Start writing" then.
  // Whether it is such a text is asked of the page as all of the patch leaves it.
  const words = kind === 'heading' ? ['heading', 'text'] : kind === 'paragraph' ? ['text'] : [];
  let emptied = false;
  for (const [field, value] of changes) {
    const old = Object.getOwnPropertyDescriptor(block, field);
    const fits = own(FIELDS[kind], field), fitsOld = oldField(kind, field, old?.value, names);
    if (!fits && !fitsOld) throw new OpRefused('field', 'field is not editable on this block');
    const check = (value) => fits?.(value, block) || fitsOld?.(value);
    const removable = (field === 'label' && type !== 'action') || field === 'anchor';
    const copied = copy(value, 'set');
    if (!saved?.has(field) && !(removable && copied === undefined) && !check(copied)
      && !(swap && field === 'alt') && !(copied === '' && words.includes(field) && (emptied = !!mayBeEmpty(next, id))))
      throw new OpRefused('value', `invalid value for ${field}`);

    inverse.set[field] = copy(old?.value, 'section');

    const replacement = saved?.has(field) ? saved.get(field) : copied === undefined ? undefined : { value: copied };
    if (replacement) {
      Object.defineProperty(block, field, {
        value: saved?.has(field) ? copy(replacement.value, 'set') : replacement.value,
        enumerable: true, configurable: true, writable: true,
      });
    } else delete block[field];
    if (old?.value === undefined ? !!old || !removable : !check(old.value)) slots.set(field, old);
  }
  if (emptied && !mayBeEmpty(next, id)) throw new OpRefused('value', `invalid value for ${words[0]}`);
  const shared = names.includes('anchor') ? anchorStep(next, id, own(block, 'anchor'), inverse.set.anchor,
    saved?.has('anchor') && restore) : undefined;
  if (shared) slots.set('anchor', { value: inverse.set.anchor });
  const faults = findings(next).filter((finding) => !before.has(key(finding)));
  if (faults.length) throw new OpRefused('invalid', `patch-block would break seam 1: ${faults[0].message}`, faults);
  if (slots.size) {
    Object.freeze(inverse.set);
    restorations.set(Object.freeze(inverse), { type, shared, slots });
  }
  return { section: next, inverse };
}

/** @param {Section} section @param {unknown} op */
export function applySectionOp(section, op) {
  if (isPatchBlockOp(op)) return applyBlockPatch(section, op);
  const data = opData(op);
  if (!isArrangeVerb(own(data, 'op'))) throw new OpRefused('op', 'expected a section op');
  return applyOp(section, /** @type {ArrangeOp} */ (data));
}

/** Serialize unset slots and private restoration permissions. */
export function encodeHistoryOp(op) {
  if (op.op !== 'patch-block' || !op.set) return { op };
  const restore = restorations.get(op);
  const unset = Object.keys(op.set).filter((key) => op.set[key] === undefined);
  return { op, ...(unset.length && { unset }), ...(restore && { restore: {
    type: restore.type, shared: sharedIds(restore.shared),
    slots: [...restore.slots].map(([key, slot]) => [key, Boolean(slot)]),
  } }) };
}

/** Reattach the private restoration to an inverse read from the standalone history store. */
export function decodeHistoryOp({ op, unset = [], restore }) {
  if (!op || typeof op.op !== 'string') throw new Error('Invalid stored history op');
  for (const key of unset) Object.defineProperty(op.set, key, { value: undefined, enumerable: true });
  if (restore) {
    const { type, slots } = restore, shared = sharedIds(restore.shared);
    restorations.set(op, { type, shared, slots: new Map(slots.map(([key, present]) => [key, present ? {
      value: op.set[key], enumerable: true, configurable: true, writable: true,
    } : undefined])) });
  }
  return op;
}
