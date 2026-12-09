import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType, isRecord } from '../model/binding.js';
import { blockName } from '../model/block-name.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {'web' | 'mail' | 'tui'} Surface */
/** @typedef {{ blockId: string, field: string }} FieldRef */
/** @typedef {{ id: string, dependsOn: string[] }} Step */
/** @typedef {Finding & { severity: 'blocking' | 'warning', surface?: Surface }} Diagnostic */
/** @typedef {(code: string, path: string, message: string) => void} Report */
/** @typedef {{ ok: boolean, surface?: string, issues?: Finding[] }} ParityReport */
/** @typedef {{ ok: boolean, violations?: Finding[] }} TasteReport */
/** @typedef {{ fields?: readonly FieldRef[], parity?: ParityReport }} ArtifactReport */
/** @typedef {{ checkpoint?: ArtifactReport, candidate?: ArtifactReport, taste?: TasteReport }} SurfaceEvidence */
/** @typedef {{ surfaces?: readonly string[], schema?: DocSchema, values?: DocValues,
 *   evidence?: Partial<Record<'mail' | 'tui', SurfaceEvidence>> }} Options */

const TRANSLATED = /** @type {const} */ (['mail', 'tui']);
const SURFACES = /** @type {const} */ (['web', ...TRANSLATED]);
const TRANSFORMS = { mail: 'web-to-mail', tui: 'web-to-tui' };
/** @type {(value: unknown) => value is string} */
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const ownValue = (value, key) => isRecord(value) ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
const refKey = (/** @type {FieldRef} */ ref) => JSON.stringify([ref.blockId, ref.field]);

/** @param {DocSchema} schema @param {DocValues} values @param {Report} report @returns {DocSchema} */
function checkSchema(schema, values, report) {
  if (!isRecord(schema) || !hasText(schema.type) || !Array.isArray(schema.fields)) {
    report('field-schema', 'schema', 'A Document Field schema needs a type and an ordered field list');
    return { type: 'page', fields: [] };
  }
  if (!isRecord(values)) report('field-values', 'values', 'Document Field values must be a record');
  const fields = new Set();
  const valid = schema.fields.filter((field, index) => {
    const path = `schema.fields[${index}]`;
    const parts = fieldPath(field?.name);
    if (!parts || !isFieldType(field.type) || typeof field.title !== 'string'
        || (field.required !== undefined && typeof field.required !== 'boolean')) {
      report('field-schema', path, 'A field needs a safe path, supported type, title and valid required flag');
      return false;
    }
    if (fields.has(field.name)) {
      report('field-duplicate', path, `The schema already declares ${field.name}`);
      return false;
    }
    fields.add(field.name);
    const value = parts.reduce(ownValue, /** @type {unknown} */ (values));
    if (value == null && field.required) {
      report('field-required', `values.${field.name}`, 'A required Document Field has no stored value');
    } else if (value != null && !acceptsFieldValue(field.type, value)) {
      report('field-value', `values.${field.name}`, 'The stored value has the wrong Document Field type');
    }
    return true;
  });
  return { type: schema.type, fields: valid };
}

/** @param {BindingBlock} block @param {DocSchema} schema @param {string} path @param {Report} report */
function blockFields(block, schema, path, report) {
  const names = new Set();
  const issue = bindingFinding(block, schema, `${path}.binding`);
  if (issue) report(issue.code, issue.path, issue.message);
  else if (block.binding) names.add(block.binding.field);

  const refs = ownValue(block.intent, 'boundFieldRefs');
  if (refs !== undefined && !Array.isArray(refs)) {
    report('field-refs', `${path}.intent.boundFieldRefs`, 'Author intent needs a list of Document Field paths');
  }
  if (Array.isArray(refs)) {
    for (const [index, field] of refs.entries()) {
      if (!fieldPath(field) || !schema.fields.some(({ name }) => name === field)) {
        const at = `${path}.intent.boundFieldRefs[${index}]`;
        report('field-ref', at, 'The field reference must name a Document Field in the schema');
      } else names.add(field);
    }
  }
  return [...names].sort().map((field) => ({ blockId: block.id, field }));
}

/** @param {unknown} doc @param {DocSchema} schema @param {Report} report
 * @param {Map<string, unknown>} blocksById @returns {FieldRef[]}
 */
function sourceFields(doc, schema, report, blocksById) {
  /** @type {FieldRef[]} */
  const refs = [];
  let leaves = 0;
  /** @param {unknown} blocks @param {string} path */
  function visit(blocks, path) {
    if (!Array.isArray(blocks)) {
      report('block-list', path, 'An ordered block list is required');
      return;
    }
    for (const [index, block] of blocks.entries()) {
      const at = `${path}[${index}]`;
      if (!isRecord(block) || !hasText(block.id) || !hasText(block.type) || blocksById.has(block.id)) {
        report('block-identity', at, 'Each block needs a unique ID and a type');
        continue;
      }
      blocksById.set(block.id, block);
      refs.push(...blockFields(/** @type {BindingBlock} */ (block), schema, at, report));
      if (block.type === 'section') visit(block.blocks, `${at}.blocks`);
      else leaves++;
    }
  }
  visit(isRecord(doc) ? doc.blocks : undefined, 'doc.blocks');
  if (!leaves) report('empty-web', 'doc.blocks', 'The canonical Web document needs a renderable block');
  return refs;
}

/** @param {readonly FieldRef[]} expected @param {readonly FieldRef[] | undefined} actual
 * @param {string} path @param {Report} report @param {(id: string) => string} nameOf
 */
function checkCoverage(expected, actual, path, report, nameOf) {
  /** @type {Map<string, FieldRef>} */
  const covered = new Map();
  if (actual !== undefined && !Array.isArray(actual)) {
    report('field-coverage', path, 'Field coverage must list block IDs and Document Field paths');
  }
  if (Array.isArray(actual)) {
    for (const [index, ref] of actual.entries()) {
      if (!isRecord(ref) || !hasText(ref.blockId) || typeof ref.field !== 'string' || !fieldPath(ref.field)) {
        report('field-coverage', `${path}[${index}]`, 'Coverage needs a block ID and a safe Document Field path');
        continue;
      }
      const entry = { blockId: ref.blockId, field: ref.field };
      covered.set(refKey(entry), entry);
    }
  }
  const missing = expected.filter((ref) => !covered.delete(refKey(ref)));
  for (const { blockId, field } of missing) {
    report('field-missing', path, `“${nameOf(blockId)}” needs coverage for ${field}`);
  }
  const unexpected = [...covered.keys()].sort().map((key) => {
    const ref = covered.get(key);
    const { blockId, field } = ref;
    report('field-unexpected', path, `“${nameOf(blockId)}” introduces a reference to ${field}`);
    return ref;
  });
  return { missing, unexpected };
}

/** @param {string} id @param {...string} dependsOn @returns {Step} */
function step(id, ...dependsOn) {
  return { id, dependsOn };
}

/** @param {boolean | undefined} ok @param {Finding[] | undefined} findings */
function passes(ok, findings) {
  return ok === true && (findings === undefined || Array.isArray(findings) && findings.length === 0);
}

/** @param {'mail' | 'tui'} surface @param {SurfaceEvidence | undefined} evidence
 * @param {FieldRef[]} expected @param {Report} block @param {Report} warn @param {(id: string) => string} nameOf
 */
function translatedBuild(surface, evidence, expected, block, warn, nameOf) {
  const taste = evidence?.taste;
  const artifact = passes(taste?.ok, taste?.violations) ? 'candidate' : 'checkpoint';
  const root = `evidence.${surface}`;
  if (artifact === 'checkpoint') {
    if (taste === undefined) warn('taste-pending', `${root}.taste`, 'Taste review is pending, so use the checkpoint');
    else warn('taste-rejected', `${root}.taste`, 'Taste review did not pass, so use the checkpoint');
  }
  const selected = evidence?.[artifact];
  const path = `${root}.${artifact}`;
  const coverage = checkCoverage(expected, selected?.fields, `${path}.fields`, block, nameOf);
  const parity = selected?.parity;
  if (parity === undefined) {
    block('parity-pending', `${path}.parity`, 'The selected artifact needs a Parity report');
  } else if (parity?.surface !== undefined && parity.surface !== surface) {
    block('parity-surface', `${path}.parity.surface`, 'The Parity report must cover this surface');
  } else if (!passes(parity?.ok, parity?.issues)) {
    block('parity-failed', `${path}.parity`, 'The selected artifact failed the Parity audit');
  }

  const transform = `${surface}:transform`;
  const review = `${surface}:taste`;
  const render = `${surface}:render`;
  const fields = `${surface}:check-fields`;
  return {
    surface,
    artifact,
    requiredTransforms: [TRANSFORMS[surface]],
    coverage,
    steps: [
      step(transform, 'web:check-fields'), step(review, transform), step(render, review),
      step(fields, render), step(`${surface}:parity`, 'web:render', fields),
    ],
  };
}

/**
 * Describe the build in dependency order, with Web as the canonical input for every requested translation.
 * The caller supplies Taste, Parity and emitted field references for this snapshot. Taste selects the candidate
 * only after review passes. Coverage and Parity must pass for the artifact that will ship.
 * Readiness here is a build result. The publish wall still requires its proof bundle for the exact revision.
 * @param {unknown} doc A PortableDoc or section with ordered blocks.
 * @param {Options} [options]
 */
export function planSurfaceBuild(doc, {
  surfaces = SURFACES, schema = { type: 'page', fields: [] }, values = {}, evidence = {},
} = {}) {
  /** @type {Diagnostic[]} */
  const diagnostics = [];
  /** @param {Diagnostic['severity']} severity @param {Surface} [surface] @returns {Report} */
  const report = (severity, surface) => (code, path, message) => {
    diagnostics.push({ code, path, message, severity, ...(surface && { surface }) });
  };
  const requested = new Set();
  const invalid = report('blocking');
  if (!Array.isArray(surfaces) || surfaces.length === 0) {
    invalid('surface-list', 'surfaces', 'Request at least one Tier-1 surface');
  } else {
    for (const [index, surface] of surfaces.entries()) {
      if (SURFACES.includes(surface)) requested.add(surface);
      else invalid('surface-unsupported', `surfaces[${index}]`, 'The build supports Web, Mail and TUI');
    }
  }

  if (!requested.size) return { ready: false, requiredFields: [], builds: [], diagnostics };
  const webReport = report('blocking', 'web');
  const valid = checkSchema(schema, values, webReport);
  /** @type {Map<string, unknown>} */ const blocks = new Map();
  const requiredFields = sourceFields(doc, valid, webReport, blocks);
  const nameOf = (id) => blockName(blocks.get(id), values, valid.fields);
  const webReady = diagnostics.every((finding) => finding.surface !== 'web');
  const web = {
    surface: /** @type {const} */ ('web'),
    artifact: /** @type {const} */ ('canonical'),
    requiredTransforms: [],
    coverage: { missing: [], unexpected: [] },
    steps: [step('web:validate'), step('web:check-fields', 'web:validate'), step('web:render', 'web:check-fields')],
    ready: webReady,
  };
  const builds = [
    web,
    ...TRANSLATED.filter((surface) => requested.has(surface)).map((surface) => {
      const start = diagnostics.length;
      const build = translatedBuild(surface, evidence?.[surface], requiredFields, report('blocking', surface),
        report('warning', surface), nameOf);
      const ready = webReady && !diagnostics.slice(start).some((finding) => finding.severity === 'blocking');
      return { ...build, ready };
    }),
  ];
  return { ready: diagnostics.every((finding) => finding.severity === 'warning'), requiredFields, builds, diagnostics };
}
