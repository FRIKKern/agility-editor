import { fieldPath, isRecord } from '../model/binding.js';
import { isPinned } from '../model/place.js';

/** @import { Block, PlaceLayout } from '../model/types.js' */
/** @import { DocSchema, FieldBinding } from '../model/binding.js' */
/** @typedef {Block & { blocks?: DiffBlock[], layout?: Partial<PlaceLayout>, binding?: FieldBinding }} DiffBlock */
/** @typedef {Partial<DiffBlock> & { sections?: DiffBlock[], section?: DiffBlock, schema?: DocSchema,
 *   doc?: Record<string, unknown> }} Snapshot */
/** @typedef {'block-content' | 'block-added' | 'block-removed' | 'placement' | 'frame-settings' | 'field-schema'
 *   | 'field-binding' | 'field-value' | 'author-intent'} ChangeKind */
/** @typedef {{ kind: ChangeKind, blockId?: string, sectionId?: string, frame?: string, field?: string,
 *   property?: string }} Target */
/** @typedef {Target & { before: unknown, after: unknown }} Change */
/** @typedef {'same-block-content' | 'same-frame-placement-overlap' | 'same-field-binding-divergence'
 *   | 'edit-vs-delete'} ConflictKind */
/** @typedef {{ kind: ConflictKind, left: Change, right: Change }} Conflict */
/** @typedef {Map<string, { target: Target, value: unknown }>} Slots */
/** @typedef {Map<string, Change>} Ledger */

const envelopeKeys = new Set([
  'id', 'type', 'blocks', 'sections', 'section', 'layout', 'schema', 'doc', 'binding', 'intent', 'authorIntent',
]);

/** @param {Target} target */
const key = ({ kind, blockId, sectionId, frame, field, property }) =>
  JSON.stringify([kind, blockId ?? '', sectionId ?? '', frame ?? '', field ?? '', property ?? '']);

/** @param {string} a @param {string} b */
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** @param {string} property @param {string} [blockId] @returns {Target} */
const intentAt = (property, blockId) =>
  ({ kind: 'author-intent', ...(blockId !== undefined && { blockId }), property });

/** @param {unknown} a @param {unknown} b */
function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => equal(value, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((name) => Object.hasOwn(b, name) && equal(a[name], b[name]));
}

/** Detach JSON values and sort their object keys. */
function copy(/** @type {unknown} */ value) {
  if (Array.isArray(value)) return value.map(copy);
  if (isRecord(value)) return Object.fromEntries(Object.keys(value).sort().map((name) => [name, copy(value[name])]));
  return value;
}

/** @param {Snapshot} snapshot @param {Set<string>} fields */
function index(snapshot, fields) {
  /** @type {Slots} */ const slots = new Map();
  /** @param {Target} target @param {unknown} value */
  function put(target, value) {
    if (value !== undefined) slots.set(key(target), { target, value });
  }

  /** @param {DiffBlock[]} blocks @param {string} [parent] */
  function children(blocks, parent) {
    put(intentAt('reading-order', parent), blocks.map(({ id }) => id));
    for (const block of blocks) visit(block, parent);
  }

  /** @param {DiffBlock} block @param {string} [parent] */
  function visit(block, parent) {
    const { id: blockId, blocks, binding, intent, authorIntent, layout, ...content } = block;
    put({ kind: 'block-content', blockId }, content);
    put({ kind: 'field-binding', blockId }, binding);
    put(intentAt('intent', blockId), intent);
    put(intentAt('authorIntent', blockId), authorIntent);
    put(intentAt('parent', blockId), parent ?? null);
    if (fieldPath(binding?.field)) fields.add(binding.field);
    if (blocks) children(blocks, blockId);
    if (!layout) return;
    const { frames, relations, ...settings } = layout;
    put(intentAt('layout', blockId), settings);
    put(intentAt('relations', blockId), relations);
    for (const [frame, entry] of Object.entries(frames ?? {})) {
      const { places, pin, ...config } = entry;
      put({ kind: 'frame-settings', sectionId: blockId, frame }, { ...config, pinned: isPinned(entry) });
      put({ kind: 'author-intent', sectionId: blockId, frame, property: 'pin' }, pin);
      for (const [id, place] of Object.entries(places ?? {}))
        put({ kind: 'placement', blockId: id, sectionId: blockId, frame }, place);
    }
  }

  if (snapshot.type === 'section' && typeof snapshot.id === 'string') visit(/** @type {DiffBlock} */ (snapshot));
  else {
    put(intentAt('intent'), snapshot.intent);
    put(intentAt('authorIntent'), snapshot.authorIntent);
    children(snapshot.sections ?? snapshot.blocks ?? (snapshot.section ? [snapshot.section] : []));
  }
  put({ kind: 'field-schema', property: 'type' }, snapshot.schema?.type);
  for (const schemaField of snapshot.schema?.fields ?? []) {
    const field = schemaField.name;
    put({ kind: 'field-schema', field }, schemaField);
    if (fieldPath(field)) fields.add(field);
  }
  return { slots, put, snapshot };
}

/** @param {Snapshot[]} snapshots */
function indexes(...snapshots) {
  /** @type {Set<string>} */ const fields = new Set();
  const indexed = snapshots.map((snapshot) => index(snapshot, fields));
  for (const { put, snapshot } of indexed) {
    for (const field of fields) {
      const path = fieldPath(field);
      if (snapshot.doc == null && envelopeKeys.has(path[0])) continue;
      const value = path.reduce((record, name) => {
        return isRecord(record) ? Object.getOwnPropertyDescriptor(record, name)?.value : undefined;
      }, /** @type {unknown} */ (snapshot.doc ?? snapshot));
      put({ kind: 'field-value', field }, value);
    }
  }
  return indexed.map(({ slots }) => slots);
}

/** Project both orders onto their shared siblings.
 * @param {unknown} before @param {unknown} after
 */
function sharedOrder(before, after) {
  const prior = new Set(Array.isArray(before) ? before : []);
  const next = new Set(Array.isArray(after) ? after : []);
  return [[...prior].filter((id) => next.has(id)), [...next].filter((id) => prior.has(id))];
}

/** @param {Slots} before @param {Slots} after */
function changes(before, after) {
  /** @type {Ledger} */ const changed = new Map();
  for (const [id, { target }] of new Map([...before, ...after])) {
    let prior = before.get(id)?.value;
    let next = after.get(id)?.value;
    if (target.property === 'reading-order') [prior, next] = sharedOrder(prior, next);
    if (target.property === 'parent' && (prior === undefined || next === undefined)) continue;
    if (equal(prior, next)) continue;
    const entry = { ...target, before: prior, after: next };
    if (target.kind === 'block-content' && (prior === undefined || next === undefined)) {
      const removed = next === undefined;
      entry.kind = removed ? 'block-removed' : 'block-added';
      const parent = key(intentAt('parent', target.blockId));
      const sectionId = (removed ? before : after).get(parent)?.value;
      if (typeof sectionId === 'string') entry.sectionId = sectionId;
    }
    changed.set(id, entry);
  }
  return changed;
}

/** Diff section, document or binding snapshots. Undefined marks absence.
 * @param {Snapshot} beforeDoc @param {Snapshot} afterDoc @returns {Change[]}
 */
export function diffDocs(beforeDoc, afterDoc) {
  const [before, after] = indexes(beforeDoc, afterDoc);
  return [...changes(before, after).values()].sort((a, b) => order(key(a), key(b))).map((entry) => copy(entry));
}

/** @param {Change} change @param {Ledger} other */
function deletionFor(change, other) {
  const { after, property, sectionId, frame } = change;
  if (after === undefined) return;
  const blocks = [change.blockId, sectionId, property === 'parent' ? after : undefined];
  if (property === 'relations' && Array.isArray(after)) {
    for (const relation of after) {
      if (relation?.rel === 'lead') blocks.push(relation.block);
      if (relation?.rel === 'align' && Array.isArray(relation.blocks)) blocks.push(...relation.blocks);
    }
  }
  for (const blockId of blocks) {
    if (typeof blockId !== 'string') continue;
    const block = other.get(key({ kind: 'block-content', blockId }));
    if (block?.kind === 'block-removed') return block;
  }
  if (frame !== undefined) {
    const settings = other.get(key({ kind: 'frame-settings', sectionId, frame }));
    if (settings && settings.after === undefined) return settings;
  }
  const field = change.kind === 'field-binding' && isRecord(after) ? after.field : change.field;
  if (typeof field === 'string') {
    const schema = other.get(key({ kind: 'field-schema', field }));
    if (schema && schema.after === undefined) return schema;
  }
}

/** @param {Change} change */
function conflictKind(change) {
  if (change.kind.startsWith('field-')) return 'same-field-binding-divergence';
  return change.frame === undefined ? 'same-block-content' : 'same-frame-placement-overlap';
}

/** @param {unknown} value */
const area = (value) => isRecord(value) && Array.isArray(value.area) ? value.area : undefined;

/** @param {unknown} first @param {unknown} second */
function overlaps(first, second) {
  const a = area(first), b = area(second);
  return Boolean(a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]);
}

/** @param {Slots} left @param {Slots} right @param {Ledger} leftEdits
 * @param {Ledger} rightEdits @param {Conflict[]} conflicts
 */
function addOverlaps(left, right, leftEdits, rightEdits, conflicts) {
  const moved = (/** @type {Ledger} */ edits) => [...edits.values()]
    .filter(({ kind, before, after }) => kind === 'placement' && area(after) && !equal(area(before), area(after)));
  const frameOf = (/** @type {Change} */ move) => JSON.stringify([move.sectionId, move.frame]);
  /** @type {Map<string, Change[]>} */ const frames = new Map();
  for (const move of moved(rightEdits)) {
    const frame = frameOf(move);
    const group = frames.get(frame) ?? [];
    group.push(move);
    frames.set(frame, group);
  }
  for (const lhs of moved(leftEdits)) {
    for (const rhs of frames.get(frameOf(lhs)) ?? []) {
      if (lhs.blockId === rhs.blockId || !overlaps(lhs.after, rhs.after)) continue;
      if (overlaps(lhs.after, left.get(key(rhs))?.value) || overlaps(right.get(key(lhs))?.value, rhs.after)) continue;
      conflicts.push({ kind: 'same-frame-placement-overlap', left: lhs, right: rhs });
    }
  }
}

/** @param {Change} a @param {Change} b @param {Slots} left @param {Slots} right */
function converges(a, b, left, right) {
  if (!equal(a.after, b.after)) return false;
  if (a.kind !== 'block-added') return true;
  if (a.sectionId !== b.sectionId) return false;
  const id = key(intentAt('reading-order', a.sectionId));
  const [beforeLeft, beforeRight] = sharedOrder(left.get(id)?.value, right.get(id)?.value)
    .map((ids) => ids.slice(0, ids.indexOf(a.blockId)).sort());
  return equal(beforeLeft, beforeRight);
}

/** Compare branches against a shared base. Conflicts carry both ledger entries.
 * @param {Snapshot} baseDoc @param {Snapshot} leftDoc @param {Snapshot} rightDoc
 * @returns {{ mergeable: boolean, conflicts: Conflict[] }}
 */
export function detectConcurrentConflicts(baseDoc, leftDoc, rightDoc) {
  const [base, left, right] = indexes(baseDoc, leftDoc, rightDoc);
  const leftEdits = changes(base, left), rightEdits = changes(base, right);
  /** @type {Conflict[]} */ const conflicts = [];

  for (const id of new Set([...leftEdits.keys(), ...rightEdits.keys()])) {
    const lhs = leftEdits.get(id), rhs = rightEdits.get(id);
    const deletedLeft = rhs && deletionFor(rhs, leftEdits);
    const deletedRight = lhs && deletionFor(lhs, rightEdits);
    if (deletedLeft) conflicts.push({ kind: 'edit-vs-delete', left: deletedLeft, right: rhs });
    if (deletedRight) conflicts.push({ kind: 'edit-vs-delete', left: lhs, right: deletedRight });
    if (lhs && rhs && !deletedLeft && !deletedRight && !converges(lhs, rhs, left, right)) {
      conflicts.push({ kind: conflictKind(lhs), left: lhs, right: rhs });
    }
  }
  addOverlaps(left, right, leftEdits, rightEdits, conflicts);
  conflicts.sort((a, b) => order(key(a.left), key(b.left)) || order(key(a.right), key(b.right)));
  return { mergeable: conflicts.length === 0, conflicts: conflicts.map((entry) => copy(entry)) };
}
