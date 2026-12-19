// The Tier-1 build plan: Web is the canonical input for every requested translation. The document and the options
// are read once per call as own data (surface-plan-read.js): no caller getter, planted prototype key, lying list or
// proxy trap decides a field, a block or a readiness, and the checks (surface-plan-check.js) run on our own copies
// with built-ins taken at load. Block names in messages come from blockName, whose projectBlock
// (model/binding.js) still assigns plainly, so a setter planted on Object.prototype can change a message's wording.
// A read past the call's budget or depth is a blocking `read-steps` or `read-depth` finding that names the argument,
// never a quiet empty plan. Every object this returns is fresh and its own.
import { blockName } from '../model/block-name.js';
import { checkCoverage, checkSchema, holds, record, sourceFields } from './surface-plan-check.js';
import { append, charge, copyOf, field, isList, isStop, MAX_DEPTH, MAX_STEPS, newReads, own, put }
  from './surface-plan-read.js';

/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('./surface-plan-read.js').Reads} Reads */
/** @typedef {import('./surface-plan-check.js').Report} Report */
/** @typedef {'web' | 'mail' | 'tui'} Surface */
/** @typedef {{ blockId: string, field: string }} FieldRef */
/** @typedef {{ id: string, dependsOn: string[] }} Step */
/** @typedef {Finding & { severity: 'blocking' | 'warning', surface?: Surface }} Diagnostic */
/** @typedef {{ ok: boolean, surface?: string, issues?: Finding[] }} ParityReport */
/** @typedef {{ ok: boolean, violations?: Finding[] }} TasteReport */
/** @typedef {{ fields?: readonly FieldRef[], parity?: ParityReport }} ArtifactReport */
/** @typedef {{ checkpoint?: ArtifactReport, candidate?: ArtifactReport, taste?: TasteReport }} SurfaceEvidence */
/** @typedef {{ surfaces?: readonly string[], schema?: DocSchema, values?: DocValues,
 *   evidence?: Partial<Record<'mail' | 'tui', SurfaceEvidence>> }} Options */
/** @typedef {{ surface: Surface, artifact: string, requiredTransforms: string[],
 *   coverage: { missing: FieldRef[], unexpected: FieldRef[] }, steps: Step[], ready: boolean }} Build */
/** @typedef {{ ready: boolean, requiredFields: FieldRef[], builds: Build[], diagnostics: Diagnostic[] }} Plan */

const SURFACES = /** @type {const} */ (['web', 'mail', 'tui']);
const TRANSLATED = /** @type {const} */ (['mail', 'tui']);

/** A fresh ordinary object holding `pairs` as its own data. @template T @param {unknown[]} pairs @returns {T} */
function made(pairs) {
  const out = {};
  for (let i = 0; i < pairs.length; i += 2) put(out, /** @type {string} */ (pairs[i]), pairs[i + 1]);
  return /** @type {T} */ (out);
}

/** @param {string} id @param {string[]} dependsOn @returns {Step} */
const step = (id, dependsOn) => made(['id', id, 'dependsOn', dependsOn]);

/** A fresh one-item or two-item list. @param {string[]} items */
function listOf(...items) {
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < items.length; i += 1) append(out, items[i]);
  return out;
}

/** Whether a report passes: `ok` is true and its findings, when given, are an empty list.
 * @param {Reads} reads @param {unknown} report @param {string} key */
function passes(reads, report, key) {
  const findings = own(reads, report, key);
  return own(reads, report, 'ok') === true && (findings === undefined || isList(findings) && findings.length === 0);
}

/** The translated build for one surface, reading its Taste review, the artifact it selects, that artifact's field
 * coverage and its Parity report. @param {Reads} reads @param {'mail' | 'tui'} surface @param {unknown} evidence
 * @param {FieldRef[]} expected @param {Report} block @param {Report} warn @param {(id: string) => string} nameOf */
function translatedBuild(reads, surface, evidence, expected, block, warn, nameOf) {
  const taste = own(reads, evidence, 'taste');
  const artifact = passes(reads, taste, 'violations') ? 'candidate' : 'checkpoint';
  const root = `evidence.${surface}`;
  if (artifact === 'checkpoint') {
    if (taste === undefined) warn('taste-pending', `${root}.taste`, 'Taste review is pending, so use the checkpoint');
    else warn('taste-rejected', `${root}.taste`, 'Taste review did not pass, so use the checkpoint');
  }
  const selected = own(reads, evidence, artifact), path = `${root}.${artifact}`;
  const found = checkCoverage(reads, expected, own(reads, selected, 'fields'), `${path}.fields`, block, nameOf);
  const coverage = made(['missing', found.missing, 'unexpected', found.unexpected]);
  const parity = own(reads, selected, 'parity'), claimed = own(reads, parity, 'surface');
  if (parity === undefined) {
    block('parity-pending', `${path}.parity`, 'The selected artifact needs a Parity report');
  } else if (claimed !== undefined && claimed !== surface) {
    block('parity-surface', `${path}.parity.surface`, 'The Parity report must cover this surface');
  } else if (!passes(reads, parity, 'issues')) {
    block('parity-failed', `${path}.parity`, 'The selected artifact failed the Parity audit');
  }
  const transform = `${surface}:transform`, review = `${surface}:taste`, render = `${surface}:render`;
  const fields = `${surface}:check-fields`;
  const steps = listOf();
  append(steps, step(transform, listOf('web:check-fields')));
  append(steps, step(review, listOf(transform)));
  append(steps, step(render, listOf(review)));
  append(steps, step(fields, listOf(render)));
  append(steps, step(`${surface}:parity`, listOf('web:render', fields)));
  return made(['surface', surface, 'artifact', artifact, 'requiredTransforms',
    listOf(surface === 'mail' ? 'web-to-mail' : 'web-to-tui'), 'coverage', coverage, 'steps', steps]);
}

/** The option at `key`, read once and copied as own data; `undefined` keeps the default. @param {Reads} reads
 * @param {unknown} options @param {string} key */
function option(reads, options, key) {
  reads.at = 'options';
  const value = field(reads, options, key);
  reads.at = key;
  return copyOf(reads, value);
}

/** The plan, read through `reads`. @param {Reads} reads @param {unknown} doc @param {unknown} options
 * @param {Diagnostic[]} diagnostics @returns {Plan} */
function plan(reads, doc, options, diagnostics) {
  charge(reads, 2);
  const given = option(reads, options, 'surfaces'), schemaIn = option(reads, options, 'schema');
  const valuesIn = option(reads, options, 'values'), evidenceIn = option(reads, options, 'evidence');
  const surfaces = given === undefined ? listOf(SURFACES[0], SURFACES[1], SURFACES[2]) : given;
  const schema = schemaIn === undefined ? made(['type', 'page', 'fields', []]) : schemaIn;
  const values = valuesIn === undefined ? record() : valuesIn;
  const evidence = evidenceIn === undefined ? record() : evidenceIn;
  /** @param {Diagnostic['severity']} severity @param {Surface} [surface] @returns {Report} */
  const report = (severity, surface) => (code, path, message) => {
    const pairs = ['code', code, 'path', path, 'message', message, 'severity', severity];
    if (surface !== undefined) {
      append(pairs, 'surface');
      append(pairs, surface);
    }
    append(diagnostics, made(pairs));
  };
  const requested = record(), invalid = report('blocking');
  reads.at = 'surfaces';
  if (!isList(surfaces) || surfaces.length === 0) {
    invalid('surface-list', 'surfaces', 'Request at least one Tier-1 surface');
  } else {
    for (let index = 0; index < surfaces.length; index += 1) {
      charge(reads);
      const surface = surfaces[index];
      if (surface === 'web' || surface === 'mail' || surface === 'tui') put(requested, surface, true);
      else invalid('surface-unsupported', `surfaces[${index}]`, 'The build supports Web, Mail and TUI');
    }
  }
  if (!holds(requested, 'web') && !holds(requested, 'mail') && !holds(requested, 'tui')) {
    return made(['ready', false, 'requiredFields', [], 'builds', [], 'diagnostics', diagnostics]);
  }
  reads.at = 'doc';
  const source = copyOf(reads, doc);
  reads.at = 'schema';
  const webReport = report('blocking', 'web');
  const valid = checkSchema(reads, schema, values, webReport);
  const blocks = record();
  reads.at = 'doc';
  const requiredFields = sourceFields(reads, source, valid, webReport, blocks);
  const nameOf = (/** @type {string} */ id) => blockName(/** @type {never} */ (blocks[id]),
    /** @type {never} */ (values), /** @type {never} */ (valid.fields));
  let webReady = true;
  for (let i = 0; i < diagnostics.length; i += 1) if (holds(/** @type {never} */ (diagnostics[i]), 'surface')
    && diagnostics[i].surface === 'web') webReady = false;
  const webSteps = listOf();
  append(webSteps, step('web:validate', listOf()));
  append(webSteps, step('web:check-fields', listOf('web:validate')));
  append(webSteps, step('web:render', listOf('web:check-fields')));
  /** @type {Build[]} */ const builds = [];
  append(builds, made(['surface', 'web', 'artifact', 'canonical', 'requiredTransforms', [],
    'coverage', made(['missing', [], 'unexpected', []]), 'steps', webSteps, 'ready', webReady]));
  reads.at = 'evidence';
  for (let t = 0; t < TRANSLATED.length; t += 1) {
    const surface = TRANSLATED[t];
    if (!holds(requested, surface)) continue;
    const start = diagnostics.length;
    const build = translatedBuild(reads, surface, own(reads, evidence, surface),
      requiredFields, report('blocking', surface), report('warning', surface), nameOf);
    let blocked = false;
    for (let i = start; i < diagnostics.length; i += 1) if (diagnostics[i].severity === 'blocking') blocked = true;
    put(build, 'ready', webReady && !blocked);
    append(builds, build);
  }
  let ready = true;
  for (let i = 0; i < diagnostics.length; i += 1) if (diagnostics[i].severity !== 'warning') ready = false;
  return made(['ready', ready, 'requiredFields', requiredFields, 'builds', builds, 'diagnostics', diagnostics]);
}

/**
 * Describe the build in dependency order, with Web as the canonical input for every requested translation.
 * The caller supplies Taste, Parity and emitted field references for this snapshot. Taste selects the candidate
 * only after review passes. Coverage and Parity must pass for the artifact that will ship.
 * Readiness here is a build result. The publish wall still requires its proof bundle for the exact revision.
 * Options that are no record read as none; a read past the call's budget or depth is one blocking finding.
 * @param {unknown} doc A PortableDoc or section with ordered blocks.
 * @param {Options} [options]
 * @returns {Plan}
 */
export function planSurfaceBuild(doc, options) {
  const reads = newReads();
  /** @type {Diagnostic[]} */ const diagnostics = [];
  try {
    return plan(reads, doc, options, diagnostics);
  } catch (error) {
    if (!isStop(error, reads)) throw error;
    const path = reads.at, message = reads.stop === 'read-depth'
      ? `${path} nests deeper than ${MAX_DEPTH} levels` : `${path} takes more than ${MAX_STEPS} reads`;
    /** @type {Diagnostic[]} */ const stopped = [];
    append(stopped, made(['code', reads.stop, 'path', path, 'message', message, 'severity', 'blocking']));
    return made(['ready', false, 'requiredFields', [], 'builds', [], 'diagnostics', stopped]);
  }
}
