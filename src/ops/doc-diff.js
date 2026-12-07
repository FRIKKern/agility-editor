import { fieldPath, isRecord } from '../model/binding.js';
import { isPinned } from '../model/place.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').PlaceLayout} PlaceLayout */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').FieldBinding} FieldBinding */
/** @typedef {Block & { blocks?: DiffBlock[], layout?: Partial<PlaceLayout>, binding?: FieldBinding }} DiffBlock */
/** @typedef {Partial<DiffBlock> & { sections?: DiffBlock[], section?: DiffBlock, schema?: DocSchema,
 *   doc?: Record<string, unknown> }} DocSnapshot */
/** @typedef {'block-content' | 'block-added' | 'block-removed' | 'placement' | 'frame-settings' | 'field-schema'
 *   | 'field-binding' | 'field-value' | 'author-intent'} ChangeKind */
/** @typedef {{ kind: ChangeKind, blockId?: string, sectionId?: string, frame?: string, field?: string,
 *   property?: string }} Target */
/** @typedef {Target & { before: unknown, after: unknown }} Change */
/** @typedef {'same-block-content' | 'same-frame-placement-overlap' | 'same-field-binding-divergence'
 *   | 'edit-vs-delete'} ConflictKind */
/** @typedef {{ kind: ConflictKind, left: Change, right: Change }} Conflict */
/** @typedef {Map<string, { target: Target, value: unknown }>} Slots */

/** @param {Target} target */
const key = ({ kind, blockId, sectionId, frame, field, property }) =>
  JSON.stringify([kind, blockId ?? '', sectionId ?? '', frame ?? '', field ?? '', property ?? '']);

/** @param {string} a @param {string} b */
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** @param {unknown} a @param {unknown} b */
function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => equal(value, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((name) => Object.hasOwn(b, name) && equal(a[name], b[name]));
}

/** Copy JSON values with stable object key order so the ledger is detached and serializes consistently. */
function copy(/** @type {unknown} */ value) {
  if (Array.isArray(value)) return value.map(copy);
  if (isRecord(value)) return Object.fromEntries(Object.keys(value).sort().map((name) => [name, copy(value[name])]));
  return value;
}

/** @param {DocSnapshot} snapshot */
function index(snapshot) {
  /** @type {Slots} */ const slots = new Map();
  /** @type {Set<string>} */ const fields = new Set();
  /** @param {Target} target @param {unknown} value */
  function put(target, value) {
    if (value !== undefined) slots.set(key(target), { target, value });
  }

  /** @param {DiffBlock[]} blocks @param {string} [parent] */
  function children(blocks, parent) {
    put({ kind: 'author-intent', ...(parent !== undefined && { blockId: parent }), property: 'reading-order' },
      blocks.map(({ id }) => id));
    for (const block of blocks) visit(block, parent);
  }

  /** @param {DiffBlock} block @param {string} [parent] */
  function visit(block, parent) {
    const { id: blockId, blocks, binding, intent, authorIntent, layout, ...content } = block;
    put({ kind: 'block-content', blockId }, content);
    put({ kind: 'field-binding', blockId }, binding);
    put({ kind: 'author-intent', blockId, property: 'intent' }, intent);
    put({ kind: 'author-intent', blockId, property: 'authorIntent' }, authorIntent);
    put({ kind: 'author-intent', blockId, property: 'parent' }, parent ?? null);
    if (fieldPath(binding?.field)) fields.add(binding.field);
    if (blocks) children(blocks, blockId);
    if (!layout) return;
    const { frames, relations, ...settings } = layout;
    put({ kind: 'author-intent', blockId, property: 'layout' }, settings);
    put({ kind: 'author-intent', blockId, property: 'relations' }, relations);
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
    put({ kind: 'author-intent', property: 'intent' }, snapshot.intent);
    put({ kind: 'author-intent', property: 'authorIntent' }, snapshot.authorIntent);
    children(snapshot.sections ?? snapshot.blocks ?? (snapshot.section ? [snapshot.section] : []));
  }
  put({ kind: 'field-schema', property: 'type' }, snapshot.schema?.type);
  for (const schemaField of snapshot.schema?.fields ?? []) {
    const field = schemaField.name;
    put({ kind: 'field-schema', field }, schemaField);
    if (fieldPath(field)) fields.add(field);
  }
  return { slots, fields, put, values: snapshot.doc ?? snapshot };
}

/** @param {DocSnapshot[]} snapshots */
function indexes(...snapshots) {
  const indexed = snapshots.map(index);
  const fields = new Set(indexed.flatMap(({ fields }) => [...fields]));
  for (const { put, values } of indexed) {
    for (const field of fields) {
      const value = fieldPath(field).reduce((record, name) => {
        return isRecord(record) ? Object.getOwnPropertyDescriptor(record, name)?.value : undefined;
      }, /** @type {unknown} */ (values));
      put({ kind: 'field-value', field }, value);
    }
  }
  return indexed.map(({ slots }) => slots);
}

/** Compare the relative reading order of siblings that remain; insertions and removals have their own entries.
 * @param {unknown} before @param {unknown} after
 */
function sharedOrder(before, after) {
  const prior = new Set(Array.isArray(before) ? before : []);
  const next = new Set(Array.isArray(after) ? after : []);
  return [[...prior].filter((id) => next.has(id)), [...next].filter((id) => prior.has(id))];
}

/** @param {Slots} before @param {Slots} after */
function changes(before, after) {
  /** @type {Map<string, Change>} */ const changed = new Map();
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
      const parent = key({ kind: 'author-intent', blockId: target.blockId, property: 'parent' });
      const sectionId = (removed ? before : after).get(parent)?.value;
      if (typeof sectionId === 'string') entry.sectionId = sectionId;
    }
    changed.set(id, entry);
  }
  return changed;
}

/**
 * Compare JSON snapshots of a section, a document with blocks or sections, or a binding state with section/doc/schema.
 * Entries sort by kind and target IDs. Undefined marks absence. Returned values are detached.
 * @param {DocSnapshot} beforeDoc @param {DocSnapshot} afterDoc @returns {Change[]}
 */
export function diffDocs(beforeDoc, afterDoc) {
  const [before, after] = indexes(beforeDoc, afterDoc);
  return [...changes(before, after).values()].sort((a, b) => order(key(a), key(b))).map((entry) => copy(entry));
}

/** @param {Change} change @param {Map<string, Change>} other @returns {Change | undefined} */
function deletionFor(change, other) {
  if (change.after === undefined) return;
  const { sectionId, frame } = change;
  const parent = change.property === 'parent' && typeof change.after === 'string' ? change.after : sectionId;
  for (const blockId of [change.blockId, parent]) {
    const block = other.get(key({ kind: 'block-content', blockId }));
    if (block?.kind === 'block-removed') return block;
  }
  if (frame !== undefined) {
    const settings = other.get(key({ kind: 'frame-settings', sectionId, frame }));
    if (settings && settings.after === undefined) return settings;
  }
  const field = change.kind === 'field-binding' && isRecord(change.after) ? change.after.field : change.field;
  if (typeof field === 'string') {
    const schema = other.get(key({ kind: 'field-schema', field }));
    if (schema && schema.after === undefined) return schema;
  }
}

/** @param {Change} change @returns {ConflictKind} */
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

/** @param {Map<string, Change>} ledger */
function movesByFrame(ledger) {
  /** @type {Map<string, Change[]>} */ const frames = new Map();
  for (const move of ledger.values()) {
    if (move.kind !== 'placement' || !area(move.after) || equal(area(move.before), area(move.after))) continue;
    const frame = JSON.stringify([move.sectionId, move.frame]);
    if (!frames.has(frame)) frames.set(frame, []);
    frames.get(frame).push(move);
  }
  return frames;
}

/** @param {Slots} left @param {Slots} right @param {Map<string, Change>} leftEdits
 * @param {Map<string, Change>} rightEdits @param {Conflict[]} conflicts
 */
function addOverlaps(left, right, leftEdits, rightEdits, conflicts) {
  const rightFrames = movesByFrame(rightEdits);
  for (const [frame, moves] of movesByFrame(leftEdits)) {
    for (const lhs of moves) {
      for (const rhs of rightFrames.get(frame) ?? []) {
        if (lhs.blockId === rhs.blockId || !overlaps(lhs.after, rhs.after)) continue;
        // A conflict here needs an overlap introduced by combining the edits.
        if (overlaps(lhs.after, left.get(key(rhs))?.value) || overlaps(right.get(key(lhs))?.value, rhs.after)) continue;
        conflicts.push({ kind: 'same-frame-placement-overlap', left: lhs, right: rhs });
      }
    }
  }
}

/** @param {Change} a @param {Change} b */
const converges = (a, b) => equal(a.after, b.after) && (a.kind !== 'block-added' || a.sectionId === b.sectionId);

/**
 * Compare two branches against a shared base. Conflicts carry the ledger entry from each side.
 * Equal outcomes converge. Placements are scoped to section, frame and block.
 * @param {DocSnapshot} baseDoc @param {DocSnapshot} leftDoc @param {DocSnapshot} rightDoc
 * @returns {{ mergeable: boolean, conflicts: Conflict[] }}
 */
export function detectConcurrentConflicts(baseDoc, leftDoc, rightDoc) {
  const [base, left, right] = indexes(baseDoc, leftDoc, rightDoc);
  const leftEdits = changes(base, left), rightEdits = changes(base, right);
  /** @type {Conflict[]} */ const conflicts = [];

  for (const [id, lhs] of leftEdits) {
    const rhs = rightEdits.get(id);
    if (rhs && converges(lhs, rhs)) continue;
    const deleted = deletionFor(lhs, rightEdits);
    if (deleted) conflicts.push({ kind: 'edit-vs-delete', left: lhs, right: deleted });
    else if (rhs && !deletionFor(rhs, leftEdits)) {
      conflicts.push({ kind: conflictKind(lhs), left: lhs, right: rhs });
    }
  }
  for (const [id, rhs] of rightEdits) {
    const lhs = leftEdits.get(id);
    if (lhs && converges(lhs, rhs)) continue;
    const deleted = deletionFor(rhs, leftEdits);
    if (deleted) conflicts.push({ kind: 'edit-vs-delete', left: deleted, right: rhs });
  }
  addOverlaps(left, right, leftEdits, rightEdits, conflicts);
  conflicts.sort((a, b) => order(key(a.left), key(b.left)) || order(key(a.right), key(b.right)));
  return { mergeable: conflicts.length === 0, conflicts: conflicts.map((entry) => copy(entry)) };
}
