import { acceptsFieldValue, bindingFinding, fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { planSurfaceBuild } from './surface-plan.js';

/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceId */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('./surface-plan.js').ArtifactReport & { payload: unknown }} Artifact */
/** @typedef {{ revision?: string, schema?: DocSchema, values?: Record<string, unknown>,
 *   surfaces?: Partial<Record<SurfaceId, { checkpoint?: Artifact, candidate?: Artifact }>> }} Options */

const INITIAL = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const ROUND = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setBigUint64(padded.length - 8, BigInt(bytes.length) * 8n);
  const state = new Uint32Array(INITIAL), words = new Uint32Array(64);
  const rotate = (word, bits) => (word >>> bits) | (word << (32 - bits));
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + 4 * i);
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      words[i] = words[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + words[i - 7]
        + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const choice = (e & f) ^ (~e & g), majority = (a & b) ^ (a & c) ^ (b & c);
      const first = h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + choice + ROUND[i] + words[i];
      const second = (rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + majority;
      [a, b, c, d, e, f, g, h] = [(first + second) >>> 0, a, b, c, (d + first) >>> 0, e, f, g];
    }
    [a, b, c, d, e, f, g, h].forEach((word, index) => { state[index] += word; });
  }
  return 'sha256:' + Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('');
}

/** @param {unknown} value @returns {string} */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (!isDataRecord(value)) return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

const hash = (value) => sha256(canonical(value));
const own = (value, key) => isDataRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
const named = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const byData = (a, b) => order(canonical(a), canonical(b));
const snapshot = (value, name) => copyData(value, name, (path, message) => {
  throw new TypeError(`${path} ${message}`);
});

function surfaceMap(surfaces) {
  if (!isDataRecord(surfaces)) throw new TypeError('expected a surface record');
  const entries = new Map();
  for (const [token, entry] of Object.entries(surfaces)) {
    const id = normalizeSurfaceId(token);
    if (entries.has(id)) throw new TypeError('supply email or mail once');
    const surface = /** @type {any} */ (entry);
    for (const { parity, fields } of [surface?.checkpoint ?? {}, surface?.candidate ?? {}]) {
      if (parity?.surface === 'mail') parity.surface = normalizeSurfaceId(parity.surface);
      if (Array.isArray(fields)) fields.sort(byData);
    }
    entries.set(id, surface);
  }
  return Object.fromEntries(TIER1_SURFACE_IDS.filter((id) => entries.has(id)).map((id) => [id, entries.get(id)]));
}

const bindingKey = ({ blockId, field }) => canonical([blockId, field]);

function inventory(section, schema, values) {
  const bindings = new Map();
  schema = { ...schema, fields: schema.fields.filter(isDataRecord) };
  function visit(block) {
    if (!isDataRecord(block)) return;
    const refs = own(block.intent, 'boundFieldRefs');
    const fields = new Set(Array.isArray(refs) ? refs : []);
    const binding = own(block, 'binding'), bound = own(binding, 'field') ?? null;
    if (binding !== undefined) fields.add(bound);
    for (const field of fields) {
      const path = fieldPath(field);
      const declared = path && schema.fields.find((entry) => entry?.name === field);
      const value = path?.reduce(own, values);
      const invalid = field === bound && bindingFinding(/** @type {any} */ (block), schema, 'binding');
      let status = 'resolved';
      if (!declared || invalid || (value != null && !acceptsFieldValue(declared.type, value))) status = 'stale';
      else if (value == null) status = 'missing';
      const fingerprint = hash([field === bound ? binding ?? null : null, declared ?? null, value ?? null]);
      const row = { blockId: block.id ?? null, field: typeof field === 'string' ? field : null, status, fingerprint };
      bindings.set(bindingKey(row), row);
    }
    if (Array.isArray(block.blocks)) block.blocks.forEach(visit);
  }
  visit(section);
  return [...bindings.keys()].sort().map((key) => bindings.get(key));
}

const emptySchema = { type: 'page', fields: [] };

/** Pack payloads with parity and field refs. Candidates select Stage 2.
 * Revision and values default to `_rev` and `fields`.
 * @param {unknown} section @param {Options} [options]
 */
export function packTier1Bundle(section, options = {}) {
  const authored = snapshot(section, 'section');
  const { revision = authored?._rev ?? null, schema = emptySchema, values = authored?.fields ?? {},
    surfaces: supplied = {} } = snapshot(options, 'options');
  const source = { section: authored, schema, values, revision };
  const sourceHash = hash(source);
  const surfaces = Object.fromEntries(Object.entries(surfaceMap(supplied)).map(([surface, entry]) => {
    const { checkpoint = null, candidate } = entry ?? {};
    return [surface, { stage: candidate === undefined ? 1 : 2,
      provenance: { stage: 1, checkpointHash: hash([sourceHash, surface, checkpoint]), revision },
      checkpoint, ...(candidate === undefined ? {} : { candidate }) }];
  }));
  const bindings = inventory(authored, Array.isArray(schema?.fields) ? schema : emptySchema, values);
  const body = { version: 1, source, surfaces, bindings };
  return { ...body, digest: hash(body) };
}

function verifyArtifact(artifact, surface, refs) {
  const payload = artifact?.payload, parity = artifact?.parity;
  const hasPayload = (typeof payload === 'string' && payload.trim().length > 0)
    || ((Array.isArray(payload) || isDataRecord(payload)) && Object.keys(payload).length > 0);
  return hasPayload && isDataRecord(parity) && parity.surface === surface && parity.ok === true
    && (!Object.hasOwn(parity, 'issues') || (Array.isArray(parity.issues) && parity.issues.length === 0))
    && Array.isArray(artifact.fields) && canonical(artifact.fields) === canonical(refs);
}

/** @param {unknown} bundle */
export function verifyTier1Bundle(bundle) {
  const reasons = [];
  let digestMatch = false, revisionOk = false, surfaces = {}, refs = [];
  /** @type {any} */ let source;
  try {
    const data = snapshot(bundle, 'bundle');
    if (!isDataRecord(data)) throw new TypeError('expected a bundle record');
    const { digest, ...body } = data;
    surfaces = surfaceMap(body.surfaces);
    digestMatch = digest === hash({ ...body, surfaces });
    source = body.source;
    if (body.version !== 1 || !Array.isArray(body.bindings)) reasons.push('bundle-schema');
    const { section, schema, values, revision } = source ?? {};
    if (!isDataRecord(section) || section.type !== 'section' || !isDataRecord(schema)
        || !Array.isArray(schema.fields) || !isDataRecord(values)) reasons.push('source-schema');
    else {
      const plan = planSurfaceBuild({ blocks: [section] }, { schema: /** @type {any} */ (schema),
        values, surfaces: ['web'] });
      if (!plan.ready) reasons.push('source-invalid');
      const expected = inventory(section, schema, values);
      if (canonical(body.bindings) !== canonical(expected)) reasons.push('binding-inventory');
      if (expected.some(({ status }) => status !== 'resolved')) reasons.push('binding-unresolved');
      refs = expected.map(({ blockId, field }) => ({ blockId, field })).sort(byData);
    }
    const authoredRev = own(section, '_rev');
    revisionOk = named(revision) && (authoredRev === undefined || authoredRev === revision);
    if (!revisionOk) reasons.push('source-revision');
  } catch {
    reasons.push('bundle-data');
  }
  if (!digestMatch) reasons.push('digest-mismatch');
  const sourceHash = hash(source ?? null);
  const surfaceSummary = TIER1_SURFACE_IDS.map((surface) => {
    const entry = surfaces[surface];
    if (!isDataRecord(entry)) reasons.push(`${surface}:missing`);
    const { stage, provenance, checkpoint, candidate } = entry ?? {};
    const validStage = (stage === 1 && candidate === undefined) || stage === 2;
    const pinned = validStage && revisionOk && provenance?.stage === 1
      && provenance.revision === source.revision && checkpoint != null
      && provenance.checkpointHash === hash([sourceHash, surface, checkpoint]);
    const parity = verifyArtifact(checkpoint, surface, refs)
      && (stage === 1 || verifyArtifact(candidate, surface, refs));
    if (entry && !pinned) reasons.push(`${surface}:provenance`);
    if (entry && !parity) reasons.push(`${surface}:parity`);
    return { surface, stage: stage === 1 || stage === 2 ? stage : null, pinned, parity };
  });
  return { ok: reasons.length === 0, reasons, surfaceSummary, digestMatch };
}

function changes(before, after, id = (key) => key) {
  const keys = [...new Set([...before.keys(), ...after.keys()])].sort();
  return { added: keys.filter((key) => !before.has(key)).map(id),
    removed: keys.filter((key) => !after.has(key)).map(id),
    changed: keys.filter((key) => before.has(key) && after.has(key)
      && canonical(before.get(key)) !== canonical(after.get(key))).map(id) };
}

/** Diff by surface ID and `[blockId, field]`. */
export function diffTier1Bundles(baseBundle, nextBundle) {
  const base = snapshot(baseBundle, 'baseBundle'), next = snapshot(nextBundle, 'nextBundle');
  const surfaces = (bundle) => new Map(Object.entries(surfaceMap(bundle.surfaces)));
  const bindings = (bundle) => new Map(bundle.bindings.map((row) => [bindingKey(row), row]));
  const before = surfaces(base), after = surfaces(next);
  const surfaceChanges = changes(before, after);
  const stageTransitions = surfaceChanges.changed.flatMap((surface) => {
    const from = before.get(surface)?.stage, to = after.get(surface)?.stage;
    return (from === 1 && to === 2) || (from === 2 && to === 1) ? [{ surface, from, to }] : [];
  });
  const bindingChanges = changes(bindings(base), bindings(next), (key) => JSON.parse(key));
  return { surfaces: surfaceChanges, bindings: bindingChanges, stageTransitions,
    digestChanged: base.digest !== next.digest };
}
