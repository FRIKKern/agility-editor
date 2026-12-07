import { isDataRecord } from './intent.js';

// Surface intent is presentation metadata for a document. Targets refer to canonical IDs by value.
export const TIER_1_SURFACES = Object.freeze(/** @type {const} */ (['web', 'email', 'tui']));
export const SURFACE_STAGES = Object.freeze(/** @type {const} */ (['safe-checkpoint', 'taste-layer']));

/** @typedef {typeof TIER_1_SURFACES[number]} Tier1Surface */
/** @typedef {typeof SURFACE_STAGES[number]} SurfaceStage */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {(code: string, path: string, message: string) => void} Report */
/** @typedef {{ scope: 'doc', sectionId?: never, blockId?: never }
 * | { scope: 'section', sectionId: string, blockId?: never }
 * | { scope: 'block', sectionId?: string, blockId: string }} SurfaceTarget */
/** @typedef {{ visible: boolean, density: 'compact' | 'normal' | 'spacious',
 * mediaMode: 'native' | 'static' | 'alt-text' }} SurfacePresentation */
/** @typedef {SurfaceTarget & { surface: Tier1Surface, stage: SurfaceStage }
 * & Partial<SurfacePresentation>} SurfaceOverride */
/** @typedef {SurfaceTarget & { surface: Tier1Surface, stage?: SurfaceStage }} SurfaceQuery */

const [CHECKPOINT, TASTE] = SURFACE_STAGES;
const SCOPES = ['doc', 'section', 'block'];
const TARGET_KEYS = ['surface', 'stage', 'scope', 'sectionId', 'blockId'];
const PRESENTATION_KEYS = ['visible', 'density', 'mediaMode'];
const OVERRIDE_KEYS = [...TARGET_KEYS, ...PRESENTATION_KEYS];
const DENSITIES = ['compact', 'normal', 'spacious'];
const MEDIA_MODES = ['native', 'static', 'alt-text'];

/** @param {unknown} value @returns {value is Tier1Surface} */
export function isTier1Surface(value) {
  return TIER_1_SURFACES.some((surface) => surface === value);
}

/** @param {unknown} input @param {string[]} keys @param {string} path @param {Report} report */
function readRecord(input, keys, path, report) {
  if (!isDataRecord(input)) {
    report('surface-record', path, 'Expected a plain data record');
    return;
  }
  const unknown = Reflect.ownKeys(input).filter((key) => typeof key !== 'string' || !keys.includes(key));
  for (const key of unknown.map(String).sort()) {
    report('surface-key', `${path}.${key}`, 'Unexpected surface intent field');
  }

  /** @type {Record<string, unknown>} */ const values = Object.create(null);
  let valid = unknown.length === 0;
  for (const key of keys) {
    const entry = Object.getOwnPropertyDescriptor(input, key);
    if (!entry) continue;
    if (!entry.enumerable || !Object.hasOwn(entry, 'value')) {
      report('surface-data', `${path}.${key}`, 'Expected an enumerable data property');
      valid = false;
    } else values[key] = entry.value;
  }
  if (valid) return values;
}

/** @param {unknown} id */
function isId(id) {
  return typeof id === 'string' && id.length > 0 && id.trim() === id;
}

/** @param {Record<string, unknown>} values @param {string} path @param {Report} report */
function checkTarget(values, path, report) {
  const { surface, stage, scope, sectionId, blockId } = values;
  if (!isTier1Surface(surface)) report('unsupported-surface', `${path}.surface`, 'Expected web, email or tui');
  if (stage !== CHECKPOINT && stage !== TASTE) {
    report('surface-stage', `${path}.stage`, 'Expected safe-checkpoint or taste-layer');
  }
  if (scope !== 'doc' && scope !== 'section' && scope !== 'block') {
    report('surface-scope', `${path}.scope`, 'Expected doc, section or block');
    return;
  }
  if (scope === 'section' || (scope === 'block' && Object.hasOwn(values, 'sectionId'))) {
    if (!isId(sectionId)) report('surface-id', `${path}.sectionId`, 'Expected a section ID');
  } else if (Object.hasOwn(values, 'sectionId')) {
    report('surface-id', `${path}.sectionId`, 'Section IDs apply to section or block scope');
  }
  if (scope === 'block') {
    if (!isId(blockId)) report('surface-id', `${path}.blockId`, 'Expected a block ID');
  } else if (Object.hasOwn(values, 'blockId')) {
    report('surface-id', `${path}.blockId`, 'Block IDs apply to block scope');
  }
}

/** @param {Record<string, unknown>} values @param {string} path @param {Report} report */
function checkPresentation(values, path, report) {
  if (!PRESENTATION_KEYS.some((key) => Object.hasOwn(values, key))) {
    report('surface-empty', path, 'An override needs a presentation field');
  }
  if (Object.hasOwn(values, 'visible') && typeof values.visible !== 'boolean') {
    report('surface-value', `${path}.visible`, 'Expected a boolean');
  }
  if (Object.hasOwn(values, 'density') && !DENSITIES.some((value) => value === values.density)) {
    report('surface-value', `${path}.density`, 'Expected compact, normal or spacious');
  }
  if (Object.hasOwn(values, 'mediaMode') && !MEDIA_MODES.some((value) => value === values.mediaMode)) {
    report('surface-value', `${path}.mediaMode`, 'Expected native, static or alt-text');
  }
}

/** @param {unknown} input @param {Finding[]} findings @returns {SurfaceOverride[]} */
function readOverrides(input, findings) {
  const path = 'surfaceIntent';
  if (input === undefined) return [];
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype ||
    Reflect.ownKeys(input).length !== input.length + 1) {
    findings.push({ code: 'surface-list', path, message: 'Expected a dense list of overrides' });
    return [];
  }
  /** @type {Report} */ const report = (code, path, message) => { findings.push({ code, path, message }); };
  /** @type {SurfaceOverride[]} */ const overrides = [];
  const seen = new Set();
  for (let index = 0; index < input.length; index++) {
    const at = `${path}[${index}]`;
    const entry = Object.getOwnPropertyDescriptor(input, index);
    if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) {
      report('surface-data', at, 'Expected an enumerable override entry');
      continue;
    }
    const values = readRecord(entry.value, OVERRIDE_KEYS, at, report);
    if (!values) continue;
    const count = findings.length;
    checkTarget(values, at, report);
    checkPresentation(values, at, report);
    if (findings.length !== count) continue;
    const override = /** @type {SurfaceOverride} */ (values);
    const { surface, stage, scope, sectionId, blockId } = override;
    const key = JSON.stringify([surface, stage, scope, sectionId, blockId]);
    if (seen.has(key)) report('surface-duplicate', at, 'This surface, stage and target already have an override');
    else overrides.push(override);
    seen.add(key);
  }
  return overrides;
}

/** An omitted list is valid for documents without surface intent.
 * @param {unknown} [intent] @returns {Finding[]}
 */
export function validateSurfaceIntent(intent) {
  /** @type {Finding[]} */ const findings = [];
  readOverrides(intent, findings);
  return findings;
}

export class SurfaceIntentError extends Error {
  /** @param {Finding[]} findings */
  constructor(findings) {
    super(`${findings[0].path}: ${findings[0].message}`);
    this.name = 'SurfaceIntentError';
    this.findings = findings;
  }
}

/** Compare IDs by code unit so normalized storage is independent of locale. @param {string} a @param {string} b */
function compareIds(a = '', b = '') {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** @param {unknown} intent */
function orderedOverrides(intent) {
  /** @type {Finding[]} */ const findings = [];
  const overrides = readOverrides(intent, findings);
  if (findings.length) throw new SurfaceIntentError(findings);
  return overrides.sort((a, b) => TIER_1_SURFACES.indexOf(a.surface) - TIER_1_SURFACES.indexOf(b.surface)
    || SCOPES.indexOf(a.scope) - SCOPES.indexOf(b.scope)
    || compareIds(a.sectionId, b.sectionId) || compareIds(a.blockId, b.blockId)
    || SURFACE_STAGES.indexOf(a.stage) - SURFACE_STAGES.indexOf(b.stage));
}

/** Canonical storage order is surface, scope, target IDs, then stage. Returns detached data.
 * @param {unknown} [intent] @returns {SurfaceOverride[]}
 */
export function normalizeSurfaceIntent(intent) {
  return orderedOverrides(intent).map((override) => ({ ...override }));
}

/** @param {SurfaceOverride} override @param {SurfaceQuery} target */
function applies(override, target) {
  if (override.surface !== target.surface || (override.stage === TASTE && target.stage !== TASTE)) return false;
  if (override.scope === 'doc') return true;
  if (override.sectionId !== target.sectionId) return false;
  return override.scope === 'section' || (target.scope === 'block' && override.blockId === target.blockId);
}

/** Resolve presentation for a target in its document. A block without a section ID is a direct child of the doc.
 * Each field cascades from doc to section to block. Taste overrides the checkpoint at the same target.
 * The default stage is the checkpoint. Visibility is a per-target hint with the same inheritance as other fields.
 * @param {unknown} intent @param {SurfaceQuery} query @returns {SurfacePresentation}
 */
export function resolveSurfaceIntent(intent, query) {
  /** @type {Finding[]} */ const findings = [];
  /** @type {Report} */ const report = (code, path, message) => { findings.push({ code, path, message }); };
  const values = readRecord(query, TARGET_KEYS, 'target', report);
  if (values) {
    if (!Object.hasOwn(values, 'stage')) values.stage = CHECKPOINT;
    checkTarget(values, 'target', report);
  }
  if (findings.length) throw new SurfaceIntentError(findings);
  const target = /** @type {SurfaceQuery} */ (values);

  /** @type {SurfacePresentation} */ const result = { visible: true, density: 'normal', mediaMode: 'native' };
  for (const override of orderedOverrides(intent)) {
    if (!applies(override, target)) continue;
    if (override.visible !== undefined) result.visible = override.visible;
    if (override.density !== undefined) result.density = override.density;
    if (override.mediaMode !== undefined) result.mediaMode = override.mediaMode;
  }
  return result;
}
