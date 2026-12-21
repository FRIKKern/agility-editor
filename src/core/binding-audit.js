// Binding health and Stage 2 drift. The input is read once per call as own data (binding-audit-read.js) and every
// walk, sort and compare runs on that copy with built-ins taken at load (binding-audit-walk.js), so page code that
// plants a getter, a proxy trap or a prototype member, or replaces a built-in, cannot change what is reported.
import { fieldPath } from '../model/binding.js';
import { SLOTS, allTypes, auditRef, data, fitsRef, listOf, modeOf, picker, sameType } from './binding-audit-fit.js';
import { SavedTypeError, append, auditReader, cut, get, has, json, mapAt, mapHolds, mapPut, newMap, unreadable }
  from './binding-audit-read.js';
import { fieldAt, indexSchema, isCopy, readPath, references, same, visible, walk } from './binding-audit-walk.js';

/** @typedef {import('../model/binding.js').DocSchema} Schema */
/** @typedef {Record<string, unknown>} Values */
/** @typedef {import('./binding-audit-fit.js').FieldType} FieldType */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {import('./binding-audit-fit.js').Action} Action */
/** @typedef {{code: string, surface: Surface, stage: 1 | 2, blockId: string | null, field: string | null,
 * path: string, actions: Action[]}} Issue */
/** @typedef {import('./binding-audit-read.js').Reader} Reader */
/** @typedef {import('./binding-audit-walk.js').Entry} Entry */
/** @typedef {import('./binding-audit-walk.js').Ref} Ref */
/** @typedef {import('./binding-audit-walk.js').Fields} Fields */

/** @type {Surface[]} */
const SURFACES = ['web', 'email', 'tui'];

/** @param {Ref} ref @param {Ref} next @param {Reader} reader */
function shadows(before, ref, after, next, value, type, reader) {
  const mode = ref.mode ?? modeOf(type);
  if ((next.mode ?? modeOf(type)) !== mode || !sameType(ref.type ?? type, next.type ?? type)
    || next.fallback !== ref.fallback || (ref.role && next.role !== ref.role)) return true;
  if (ref.snapshot && get(ref.snapshot, 'placeholder') !== get(next.snapshot, 'placeholder')) return true;
  if (next.snapshot && !same(get(next.snapshot, 'value'), ref.snapshot ? get(ref.snapshot, 'value') : value, reader)) {
    return true;
  }
  if (!ref.primary || typeof mode !== 'string' || !has(SLOTS, mode)) return false;
  const live = value ?? ref.fallback, slots = SLOTS[mode];
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i], expected = slot === 'src' && isCopy(live) ? get(live, slot) : live;
    if (!same(get(before, slot), get(after, slot), reader) && !same(get(after, slot), expected, reader)) return true;
  }
  return false;
}

/** The walked blocks under `root`. @param {Reader} reader */
function blocksOf(root, path, reader) {
  /** @type {Entry[]} */ const out = [];
  walk(root, path, '', false, out, reader);
  return out;
}

/**
 * Audit binding health and Stage 2 drift.
 * @param {{doc: Values, schema: Schema, surfaces: Partial<Record<Surface, object>>,
 * overlays?: Partial<Record<Surface, object>>}} input
 * @returns {{ok: boolean, issues: Issue[]}}
 */
export function auditBindings(input) {
  if (input === null || input === undefined) throw new SavedTypeError('auditBindings needs an input object');
  const reader = auditReader();
  try {
    return audit(reader.copy(input), reader);
  } catch (error) {
    if (error === reader.stop) throw unreadable();
    throw error;
  }
}

/** @param {unknown} input @param {Reader} reader */
function audit(input, reader) {
  const doc = get(input, 'doc'), surfaces = get(input, 'surfaces'), given = get(input, 'overlays');
  if (surfaces === null || surfaces === undefined) throw new SavedTypeError('auditBindings needs surfaces');
  let found = false;
  for (let i = 0; i < SURFACES.length; i++) found = found || !!get(surfaces, SURFACES[i]);
  if (!found) throw new SavedTypeError('Missing checkpoint');
  if (given === null) throw new SavedTypeError('auditBindings overlays must be an object');
  const overlays = given === undefined ? {} : given;
  const fields = indexSchema(get(get(input, 'schema'), 'fields'), reader);
  /** @type {Issue[]} */ const issues = [];
  const roles = newMap();
  for (let s = 0; s < SURFACES.length; s++) {
    const surface = SURFACES[s], checkpoint = get(surfaces, surface), overlay = get(overlays, surface);
    if (overlay && !checkpoint) throw new SavedTypeError(`${surface} overlay needs a checkpoint`);
    const prefix = `${surface}.stage2`;
    /** @param {Entry} node @param {string} root */
    const key = (node, root) => node.path === root || node.id === null ? cut(node.path, root.length) : `id:${node.id}`;
    const target = newMap(), staged = blocksOf(overlay, prefix, reader);
    for (let i = 0; i < staged.length; i++) {
      const at = key(staged[i], prefix);
      mapPut(target, at, mapHolds(target, at) ? null : staged[i]);
    }
    const overlaySchema = get(overlay, 'schema');
    const nextFields = overlaySchema === undefined ? fields : indexSchema(get(overlaySchema, 'fields'), reader);
    const nextDoc = overlay !== null && typeof overlay === 'object' && has(overlay, 'doc') ? get(overlay, 'doc') : doc;
    const entries = blocksOf(checkpoint, surface, reader);
    for (let e = 0; e < entries.length; e++) {
      const entry = entries[e], { block, id: blockId, path } = entry;
      const refs = references(entry, reader);
      if (get(block, 'type') === 'field-bound' && !refs.length) {
        append(issues, data('code', 'binding-missing', 'surface', surface, 'stage', 1, 'blockId', blockId,
          'field', null, 'path', `${path}.binding`, 'actions', listOf(picker(block, fields, reader),
            data('kind', 'create-field', 'fieldTypes', allTypes()))));
      }
      /** @type {Entry | null | undefined} */ const next = mapAt(target, key(entry, surface));
      const candidates = next ? references(next, reader) : [];
      for (let r = 0; r < refs.length; r++) {
        const ref = refs[r], { field } = ref;
        /** @param {string} code @param {number} stage @param {string} at @param {unknown} actions */
        const issue = (code, stage, at, actions) => data('surface', surface, 'blockId', blockId, 'field', field,
          'path', at, 'code', code, 'stage', stage, 'actions', actions);
        const report = (code, actions) => append(issues, issue(code, 1, ref.path, actions));
        auditRef(block, ref, doc, fields, reader, report);
        if (!fieldPath(field)) continue;
        if (visible(ref.role)) {
          const scope = `[${json(entry.parent, reader) ?? 'null'},${json(ref.role, reader)}]`;
          const first = mapAt(roles, scope);
          if (!first) mapPut(roles, scope, field);
          else if (first !== field) report('binding-role-conflict', listOf(picker(block, fields, reader, first),
            data('kind', 'detach')));
        }
        if (!overlay) continue;
        let candidate;
        for (let i = 0; candidate === undefined && i < candidates.length; i++) {
          reader.charge(1);
          const other = candidates[i];
          if (other.field === field && (!ref.primary || other.primary)) candidate = other;
        }
        const type = get(fieldAt(fields, field), 'type'), value = readPath(doc, field, reader);
        let code;
        if (!candidate || (next.hidden && !entry.hidden)) code = 'overlay-binding-drop';
        else if (!sameType(type, get(fieldAt(nextFields, field), 'type'))
          || !same(value, readPath(nextDoc, field, reader), reader)
          || (fitsRef(block, ref, type) && !fitsRef(next.block, candidate, type))
          || shadows(block, ref, next.block, candidate, value, type, reader)) code = 'overlay-binding-shadow';
        if (code) append(issues, issue(code, 2, candidate?.path ?? ref.path, listOf(picker(block, fields, reader,
          field))));
      }
    }
  }
  return /** @type {{ok: boolean, issues: Issue[]}} */ (data('ok', issues.length === 0, 'issues', issues));
}
