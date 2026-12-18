import { acceptsFieldValue, fieldPath, isFieldType } from './binding.js';
import { addSet, apply, has, inSet, isRecord, itemAt, newSet, oneCall, ownValue as own, put, readList,
  readRecord as rec, strReplace } from './field-rules-read.js';
import { bool, checkValue, lower, nonblank, safeLink, SURFACES, text, validConstraints, validSeverity }
  from './field-rules-check.js';

/** @typedef {'web' | 'email' | 'tui'} FieldSurface */
/** @typedef {'blocking' | 'warning'} Severity */
/** @typedef {import('./types.js').Finding & { surface: FieldSurface, severity: Severity }} FieldDiagnostic */
/** @typedef {'required' | keyof FieldConstraints} Rule */
/** @typedef {Partial<Record<FieldSurface, Partial<Record<Rule, Severity>>>>} SurfaceSeverity */
/** @typedef {Partial<{ minLength: number, maxLength: number, prefix: string, charset: string,
 *   format: 'url'|'email', min: number, max: number, step: number, altRequired: boolean,
 *   enum: readonly (string|number|boolean)[], minAspectRatio: number, maxAspectRatio: number }>}
 *   FieldConstraints */
/** @typedef {(rule: Rule, message: string, suffix?: string) => void} ReportRule */

const UPPER = /[A-Z]/g;

/** Findings follow field, rule, then web/email/tui order. URL fields also accept local, mailto and tel
 * links. Every object is read once, as own data, with built-ins taken at load: a hostile or revoked proxy
 * becomes a schema or value finding, never a thrown error.
 * @param {unknown} schema @param {unknown} values @returns {FieldDiagnostic[]} */
export const validateFieldRules = (schema, values) => oneCall(() => run(schema, values));

/** @param {unknown} schema @param {unknown} values */
function run(schema, values) {
  /** @type {FieldDiagnostic[]} */ const findings = [];
  /** @param {string} code @param {string} path @param {string} message
   * @param {SurfaceSeverity | undefined} [policy] @param {Rule} [rule] */
  function add(code, path, message, policy, rule) {
    for (let i = 0; i < SURFACES.length; i++) {
      const surface = SURFACES[i];
      const seen = rule === undefined ? undefined : own(own(policy, surface), rule);
      const severity = seen === 'blocking' || seen === 'warning' ? seen : 'blocking';
      put(findings, findings.length, { code, path, message, surface, severity });
    }
  }
  const fieldsList = readList(own(schema, 'fields'));
  if (!isRecord(schema) || !fieldPath(own(schema, 'type')) || !fieldsList)
    return add('field-schema', 'schema', 'Supply a schema type and field list.'), findings;
  if (!isRecord(values))
    return add('field-values', 'values', 'Supply a record of stored field values.'), findings;
  const seen = newSet();
  for (let index = 0; index < fieldsList.length; index++) {
    const field = itemAt(fieldsList, index), path = `schema.fields[${index}]`;
    const name = own(field, 'name'), type = own(field, 'type'), parts = fieldPath(name);
    const required = own(field, 'required');
    const constraints = own(field, 'constraints'), policy = own(field, 'severity');
    const fieldOwn = rec(field), hasRequired = has(fieldOwn, 'required');
    if (!isRecord(field) || !parts || !isFieldType(type) || !text(own(field, 'title'))
      || (hasRequired && !bool(required))) {
      add('field-schema', path, 'Use a safe path, type, title and optional required flag.');
      continue;
    }
    if (inSet(seen, name)) { add('field-duplicate', `${path}.name`, 'Declare this field path once.'); continue; }
    addSet(seen, name);
    const rulesOk = !has(fieldOwn, 'constraints') || validConstraints(type, constraints);
    const sevOk = !has(fieldOwn, 'severity') || validSeverity(policy);
    if (!rulesOk) add('field-constraints', `${path}.constraints`, 'Use valid constraints for this field type.');
    if (!sevOk) add('field-severity', `${path}.severity`, 'Use supported surfaces and severities.');
    if (!rulesOk || !sevOk) continue;

    let record = /** @type {unknown} */ (values);
    for (let i = 0; i < parts.length && record !== undefined; i++) record = own(record, parts[i]);
    const value = record, at = `values.${name}`;
    /** @type {ReportRule} */
    const report = (rule, message, suffix = '') => add('field-'
      + apply(strReplace, rule, [UPPER, (/** @type {string} */ l) => '-' + lower(l)]),
    at + suffix, message, policy, rule);
    if (value == null) {
      if (required) report('required', 'Supply a value for this field.');
    } else if (!(type === 'url' ? text(value) : acceptsFieldValue(type, value))) {
      add('field-value', at, 'Use the declared field type.');
    } else if (type === 'url' && !safeLink(value)) {
      add('field-url', at, 'Supply a safe link target.');
    } else if (required && (type === 'string' || type === 'text') && !nonblank(value)) {
      report('required', 'Supply a value for this field.');
    } else checkValue(type, /** @type {FieldConstraints} */ ({ __proto__: null, ...rec(constraints) }),
      value, report);
  }
  return findings;
}
