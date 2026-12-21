import { isDataRecord } from '../model/intent.js';
import { TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { canonical, hash } from './bundle-pack-hash.js';
import {
  append, changes, bindingKey, fail, hasOwn, inventory, isArray, keysOf, named, own, byData, surfaceMap,
} from './bundle-pack-parts.js';
import { put, readData, withReader } from './bundle-pack-read.js';
import { planSurfaceBuild } from './surface-plan.js';

/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceId */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('./surface-plan.js').ArtifactReport & { payload: unknown }} Artifact */
/** @typedef {{ revision?: string, schema?: DocSchema, values?: Record<string, unknown>,
 *   surfaces?: Partial<Record<SurfaceId, { checkpoint?: Artifact, candidate?: Artifact }>> }} Options */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('./bundle-pack-read.js').Reader} Reader */
/** @typedef {{ stage: 1 | 2, provenance: { stage: 1, checkpointHash: string, revision: unknown },
 *   checkpoint: Stamped, candidate?: Stamped }} Packed */
/** @typedef {{ payload: string, parity: import('./surface-plan.js').ParityReport, fields: unknown[] }} Stamped */

// Each caller argument is read once, as JSON data, by bundle-pack-read.js; what is read here after that is the copy,
// and only by own keys, so no prototype supplies a member. Every built-in is taken at load.
const apply = Reflect.apply, sort = Array.prototype.sort, parse = JSON.parse, trim = String.prototype.trim;

/** A fresh empty schema each call, so a caller who changes one handed back never reaches the next call. */
const emptySchema = () => ({ type: 'page', fields: [] });

/** Pack payloads with parity and field refs. Candidates select Stage 2.
 * Revision and values default to `_rev` and `fields`.
 * @param {unknown} section @param {Options} [options]
 */
export function packTier1Bundle(section, options = {}) {
  return withReader((reader) => {
    const authored = readData(reader, section, 'section'), opts = readData(reader, options, 'options');
    if (opts === null) fail("Cannot destructure 'options' as it is null.");
    const given = own(opts, 'revision'), suppliedSchema = own(opts, 'schema'), givenValues = own(opts, 'values');
    const revision = given === undefined ? own(authored, '_rev') ?? null : given;
    const schema = suppliedSchema === undefined ? emptySchema() : suppliedSchema;
    const values = givenValues === undefined ? own(authored, 'fields') ?? {} : givenValues;
    const supplied = own(opts, 'surfaces') === undefined ? {} : own(opts, 'surfaces');
    const source = { section: authored, schema, values, revision };
    const sourceHash = hash(source, reader);
    const map = surfaceMap(supplied, reader), ids = keysOf(map);
    /** @type {Record<string, Packed>} */ const surfaces = {};
    for (let i = 0; i < ids.length; i++) {
      const surface = ids[i], entry = map[surface];
      const checkpoint = /** @type {Stamped} */ (own(entry, 'checkpoint') === undefined ? null
        : own(entry, 'checkpoint'));
      const candidate = /** @type {Stamped | undefined} */ (own(entry, 'candidate'));
      put(surfaces, surface, { stage: candidate === undefined ? 1 : 2,
        provenance: { stage: 1, checkpointHash: hash([sourceHash, surface, checkpoint], reader), revision },
        checkpoint, ...(candidate === undefined ? {} : { candidate }) });
    }
    const bindings = inventory(authored, isArray(own(schema, 'fields')) ? /** @type {Data} */ (schema) : emptySchema(),
      values, reader);
    const body = { version: 1, source, surfaces, bindings };
    return { ...body, digest: hash(body, reader) };
  });
}

/** @param {unknown} artifact @param {string} surface @param {unknown[]} refs @param {Reader} reader */
function verifyArtifact(artifact, surface, refs, reader) {
  const payload = own(artifact, 'payload'), parity = own(artifact, 'parity'), fields = own(artifact, 'fields');
  const hasPayload = (typeof payload === 'string' && apply(trim, payload, []).length > 0)
    || ((isArray(payload) || isDataRecord(payload)) && keysOf(payload).length > 0);
  const issues = own(parity, 'issues');
  return hasPayload && isDataRecord(parity) && own(parity, 'surface') === surface && own(parity, 'ok') === true
    && (!hasOwn(parity, 'issues') || (isArray(issues) && issues.length === 0))
    && isArray(fields) && canonical(fields, reader) === canonical(refs, reader);
}

/** @param {unknown} bundle */
export function verifyTier1Bundle(bundle) {
  return withReader((reader) => {
    /** @type {string[]} */ const reasons = [];
    let digestMatch = false, revisionOk = false, refused = false;
    /** @type {Data} */ let surfaces = {};
    /** @type {unknown[]} */ let refs = [];
    /** @type {unknown} */ let source;
    try {
      const data = readData(reader, bundle, 'bundle');
      if (!isDataRecord(data)) fail('expected a bundle record');
      /** @type {Data} */ const body = {};
      const keys = keysOf(data);
      for (let i = 0; i < keys.length; i++) if (keys[i] !== 'digest') put(body, keys[i], data[keys[i]]);
      surfaces = surfaceMap(own(body, 'surfaces'), reader);
      digestMatch = own(data, 'digest') === hash({ ...body, surfaces }, reader);
      source = own(body, 'source');
      const bindings = own(body, 'bindings');
      if (own(body, 'version') !== 1 || !isArray(bindings)) append(reasons, 'bundle-schema');
      const section = own(source, 'section'), schema = own(source, 'schema'), values = own(source, 'values');
      const revision = own(source, 'revision');
      if (!isDataRecord(section) || own(section, 'type') !== 'section' || !isDataRecord(schema)
          || !isArray(own(schema, 'fields')) || !isDataRecord(values)) append(reasons, 'source-schema');
      else {
        const plan = planSurfaceBuild({ blocks: [/** @type {import('../model/types.js').Section} */ (section)] },
          { schema: /** @type {DocSchema} */ (/** @type {unknown} */ (schema)), values, surfaces: ['web'] });
        if (own(plan, 'ready') !== true) append(reasons, 'source-invalid');
        const expected = inventory(section, schema, values, reader);
        if (canonical(bindings, reader) !== canonical(expected, reader)) append(reasons, 'binding-inventory');
        let unresolved = false;
        for (let i = 0; i < expected.length; i++) if (own(expected[i], 'status') !== 'resolved') unresolved = true;
        if (unresolved) append(reasons, 'binding-unresolved');
        /** @type {unknown[]} */ const found = [];
        for (let i = 0; i < expected.length; i++) {
          append(found, { blockId: own(expected[i], 'blockId'), field: own(expected[i], 'field') });
        }
        refs = apply(sort, found, [byData(reader)]);
      }
      const authoredRev = own(section, '_rev');
      revisionOk = named(revision) && (authoredRev === undefined || authoredRev === revision);
      if (!revisionOk) append(reasons, 'source-revision');
    } catch {
      refused = true;
      append(reasons, 'bundle-data');
    }
    if (!digestMatch) append(reasons, 'digest-mismatch');
    /** @type {{ surface: string, stage: number | null, pinned: boolean, parity: boolean }[]} */
    let surfaceSummary = [];
    try {
      surfaceSummary = summarize(reasons, surfaces, source, refs, revisionOk, reader);
    } catch (error) {
      if (error !== reader.stop) throw error;
      // Past the budget no surface is checked, and the bundle is refused as data, never with a throw.
      if (!refused) append(reasons, 'bundle-data');
      surfaceSummary = [];
      for (let i = 0; i < TIER1_SURFACE_IDS.length; i++) {
        append(surfaceSummary, { surface: TIER1_SURFACE_IDS[i], stage: null, pinned: false, parity: false });
      }
    }
    return { ok: reasons.length === 0, reasons, surfaceSummary, digestMatch };
  });
}

/** Each Tier-1 surface's stage, pin and parity, its reasons appended. @param {string[]} reasons
 * @param {Data} surfaces @param {unknown} source @param {unknown[]} refs @param {boolean} revisionOk
 * @param {Reader} reader */
function summarize(reasons, surfaces, source, refs, revisionOk, reader) {
  const sourceHash = hash(source ?? null, reader);
  /** @type {{ surface: string, stage: number | null, pinned: boolean, parity: boolean }[]} */
  const surfaceSummary = [];
  for (let i = 0; i < TIER1_SURFACE_IDS.length; i++) {
    const surface = TIER1_SURFACE_IDS[i], entry = own(surfaces, surface);
    if (!isDataRecord(entry)) append(reasons, `${surface}:missing`);
    const stage = own(entry, 'stage'), provenance = own(entry, 'provenance');
    const checkpoint = own(entry, 'checkpoint'), candidate = own(entry, 'candidate');
    const validStage = (stage === 1 && candidate === undefined) || stage === 2;
    const pinned = validStage && revisionOk && own(provenance, 'stage') === 1
      && own(provenance, 'revision') === own(source, 'revision') && checkpoint != null
      && own(provenance, 'checkpointHash') === hash([sourceHash, surface, checkpoint], reader);
    const parity = verifyArtifact(checkpoint, surface, refs, reader)
      && (stage === 1 || verifyArtifact(candidate, surface, refs, reader));
    if (entry && !pinned) append(reasons, `${surface}:provenance`);
    if (entry && !parity) append(reasons, `${surface}:parity`);
    append(surfaceSummary, { surface, stage: stage === 1 || stage === 2 ? stage : null, pinned, parity });
  }
  return surfaceSummary;
}

/** @param {unknown} bundle @param {Reader} reader @returns {Data} */
function bindingsOf(bundle, reader) {
  const rows = own(bundle, 'bindings');
  if (!isArray(rows)) fail('expected a binding list');
  /** @type {Data} */ const map = { __proto__: null };
  for (let i = 0; i < rows.length; i++) put(map, bindingKey(rows[i], reader), rows[i]);
  return map;
}

/** Diff by surface ID and `[blockId, field]`. @param {unknown} baseBundle @param {unknown} nextBundle */
export function diffTier1Bundles(baseBundle, nextBundle) {
  return withReader((reader) => {
    const base = readData(reader, baseBundle, 'baseBundle'), next = readData(reader, nextBundle, 'nextBundle');
    const before = surfaceMap(own(base, 'surfaces'), reader), after = surfaceMap(own(next, 'surfaces'), reader);
    const surfaceChanges = changes(before, after, reader);
    /** @type {{ surface: unknown, from: number, to: number }[]} */ const stageTransitions = [];
    for (let i = 0; i < surfaceChanges.changed.length; i++) {
      const surface = /** @type {string} */ (surfaceChanges.changed[i]);
      const from = own(before[surface], 'stage'), to = own(after[surface], 'stage');
      if ((from === 1 && to === 2) || (from === 2 && to === 1)) append(stageTransitions, { surface, from, to });
    }
    const bindingChanges = changes(bindingsOf(base, reader), bindingsOf(next, reader), reader,
      (key) => apply(parse, undefined, [key]));
    return { surfaces: surfaceChanges, bindings: bindingChanges, stageTransitions,
      digestChanged: own(base, 'digest') !== own(next, 'digest') };
  });
}
