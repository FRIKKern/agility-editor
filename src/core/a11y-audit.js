// The view and the options are copied once per call as own data (a11y-audit-read.js), so no getter, prototype key or
// proxy trap reaches a finding, and the checks run on built-ins taken at load: no iterator, no live String, RegExp,
// Set, Array, Math or Number member, and a regular expression runs only through the taken exec.
import { fieldPath } from '../model/binding.js';
import { headingWords } from '../model/block-words.js';
import { labelWords } from '../model/rich-text.js';
import { projectCopy } from './a11y-audit-project.js';
import { copyOf, field, isList, isRecord, newReads, put } from './a11y-audit-read.js';
import { hasMediaDescription, meaningfulText, text } from './a11y-audit-text.js';

/** @typedef {import('../model/binding.js').FieldSchema & { readonly?: boolean, readOnly?: boolean }} Field */
/** @typedef {'web' | 'mail' | 'tui'} Surface */
/** @typedef {{ surface?: Surface, requireH1?: boolean, schema?: { fields: readonly Field[] } }} Options */
/** @typedef {{ code: string, severity: 'error', blockId: string | null, message: string }} Issue */
/** @typedef {(code: string, message: string, blockId?: string | null) => void} Report */
/** @typedef {{ level: number, sawH1: boolean }} Outline */
/** @typedef {{ highest: number, sawNatural: boolean }} TabOrder */
/** @typedef {Record<string, unknown>} Rec */

const apply = Reflect.apply, construct = Reflect.construct, max = Math.max;
const setHas = Set.prototype.has;
const sort = Array.prototype.sort, isInteger = Number.isInteger, isSafeInteger = Number.isSafeInteger;
const SavedRangeError = RangeError, SavedTypeError = TypeError, SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const SURFACES = new Set(['web', 'mail', 'tui']);
const MEDIA = new Set(['figure', 'image', 'img', 'media', 'video', 'audio', 'embed']);
const INPUTS = new Set(['input', 'textarea', 'select', 'textbox', 'checkbox', 'radio',
  'switch', 'toggle', 'slider', 'combobox', 'spinbutton', 'searchbox']);
const ACTIONS = new Set(['action', 'button', 'link', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);

/** Whether the set holds `value`, by the taken has. @param {Set<string>} set @param {unknown} value */
const holds = (set, value) => apply(setHas, set, [value]);

/** @param {string} a @param {string} b */
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** Block ids, null (document-wide) first, then by text. @param {string | null} a @param {string | null} b */
const compareIds = (a, b) => a === b ? 0 : a === null ? -1 : b === null ? 1 : compare(a, b);

/** Walks a copied block list in reading order, children after their block.
 * @param {unknown} list @param {Report} report @param {string | null} parent @param {(block: Rec) => void} visit */
function walk(list, report, parent, visit) {
  if (!isList(list)) {
    report('invalid-blocks', 'Provide a block list.', parent);
    return;
  }
  if (parent === null && list.length === 0) report('invalid-blocks', 'Provide at least one block.');
  for (let i = 0; i < list.length; i += 1) {
    const block = list[i];
    if (!isRecord(block) || !text(block.id) || !text(block.type)) {
      report('invalid-block', 'Each block needs an id and a type.', parent);
      continue;
    }
    visit(block);
    if (block.blocks !== undefined) walk(block.blocks, report, /** @type {string} */ (block.id), visit);
  }
}

/** @param {Rec} block @param {Outline} outline @param {Report} report */
function checkHeading(block, outline, report) {
  const id = /** @type {string} */ (block.id), level = block.level === undefined ? 2 : block.level;
  if (!meaningfulText(headingWords(block)))
    report('empty-heading', 'Give the heading text.', id);
  if (typeof level !== 'number' || !apply(isInteger, undefined, [level]) || level < 1 || level > 6) {
    report('invalid-heading-level', 'Use an integer heading level from 1 to 6.', id);
    return;
  }
  if (level === 1) {
    if (outline.sawH1) report('multiple-h1', 'Use a single level-one heading.', id);
    else if (outline.level) report('misplaced-h1', 'Put the level-one heading first in the outline.', id);
    outline.sawH1 = true;
  }
  // An omitted H1 is reported separately in strict mode.
  const previous = outline.level || 1;
  if (level > previous + 1)
    report('skipped-heading-level', `Add a level-${previous + 1} heading before this level-${level} heading.`, id);
  outline.level = level;
}

/** @param {Rec} block @param {boolean} control @param {TabOrder} order @param {Report} report */
function checkKeyboard(block, control, order, report) {
  const id = /** @type {string} */ (block.id);
  const tabIndex = block.tabIndex === undefined ? block.tabindex : block.tabIndex;
  if (block.focusTrap === true) report('focus-trap', 'KEY-1 requires a keyboard way to leave this block.', id);
  if (block.disabled === true) return;
  if (tabIndex !== undefined && (typeof tabIndex !== 'number' || !apply(isSafeInteger, undefined, [tabIndex]))) {
    report('invalid-tab-index', 'KEY-1 requires an integer tab index.', id);
    return;
  }
  const index = tabIndex === undefined ? 0 : /** @type {number} */ (tabIndex);
  if (index < 0 || block.focusable === false || block.keyboardReachable === false) {
    if (control) report('keyboard-unreachable', 'KEY-1 requires this control to be keyboard reachable.', id);
    return;
  }
  if (index > 0) {
    if (order.sawNatural || index < order.highest)
      report('tab-order', 'KEY-1 requires tab stops to follow block reading order.', id);
    order.highest = apply(max, undefined, [order.highest, index]);
  } else if (control || tabIndex === 0 || block.focusable === true) {
    order.sawNatural = true;
  }
}

/** Whether any of the given flags is true, and whether a given one differs from that. @param {unknown[]} flags */
function agree(flags) {
  let set = false, mixed = false;
  for (let i = 0; i < flags.length; i += 1) if (flags[i] === true) set = true;
  for (let i = 0; i < flags.length; i += 1) if (flags[i] !== undefined && flags[i] !== set) mixed = true;
  return { __proto__: null, set, mixed };
}

/** @param {Rec} block @param {boolean} input @param {unknown} spec @param {Report} report */
function checkBindingFlags(block, input, spec, report) {
  const id = /** @type {string} */ (block.id), binding = block.binding;
  const locks = agree([block.readonly, block.readOnly, field(binding, 'readonly'), field(binding, 'readOnly')]);
  const required = agree([block.required, field(binding, 'required')]);
  const locked = locks.set, mandatory = required.set, wants = field(spec, 'required');
  if (locks.mixed) {
    report('binding-readonly', 'Use consistent boolean readonly flags for this binding.', id);
  } else if (input && (field(spec, 'readonly') ?? field(spec, 'readOnly')) === true && !locked) {
    report('binding-readonly', 'Expose this field as readonly.', id);
  }
  if (required.mixed) {
    report('binding-required', 'Use consistent boolean required flags for this binding.', id);
  } else if (input && locked && mandatory) {
    report('binding-required', 'Remove the required flag from this readonly input.', id);
  } else if (input && !locked && wants !== undefined && wants !== mandatory) {
    report('binding-required', 'Match the required flag in the field schema.', id);
  }
}

/** The schema's field records by name, later names winning; undefined without a schema. @param {unknown} schema
 * @returns {Map<unknown, unknown> | undefined} */
function fieldsOf(schema) {
  if (!schema) return;
  const list = field(schema, 'fields');
  if (!isList(list)) throw construct(SavedTypeError, ['Give the schema a list of fields.']);
  /** @type {Map<unknown, unknown>} */ const byName = construct(SavedMap, []);
  for (let i = 0; i < list.length; i += 1) apply(mapSet, byName, [field(list[i], 'name'), list[i]]);
  return byName;
}

/**
 * Audit the supplied view's doc.blocks tree in reading order. Bound values are read from the root record.
 * Pass schema to check field declarations as well as binding keys. With requireH1, the outline must start
 * with exactly one H1. Keyboard checks use the view's declared focusTrap, keyboardReachable, and tabIndex.
 * Issues are sorted by block id, code, and message. A null block id marks a document-wide finding.
 * @param {unknown} doc @param {Options} [opts]
 * @returns {{ ok: boolean, surface: Surface, issues: Issue[] }}
 */
export function auditUniversalA11y(doc, opts) {
  const reads = newReads(), options = copyOf(reads, opts);
  const given = field(options, 'surface'), surface = given === undefined ? 'web' : given;
  if (!holds(SURFACES, surface)) throw construct(SavedRangeError, ['Use the web, mail, or tui surface.']);
  const requireH1 = field(options, 'requireH1'), fields = fieldsOf(field(options, 'schema'));
  /** @type {Issue[]} */ const issues = [];
  /** @type {Report} */
  const report = (code, message, blockId = null) => {
    put(issues, issues.length, { code, severity: 'error', blockId, message });
  };
  /** @type {Outline} */ const outline = { level: 0, sawH1: false };
  /** @type {TabOrder} */ const order = { highest: 0, sawNatural: false };
  const copied = copyOf(reads, doc), root = isRecord(copied) ? copied : { __proto__: null };
  if (root.focusTrap === true) report('focus-trap', 'KEY-1 requires a keyboard way to leave this view.');
  walk(root.blocks, report, null, (block) => {
    const id = /** @type {string} */ (block.id), type = block.type, role = block.role, binding = block.binding;
    const input = holds(INPUTS, type) || (typeof role === 'string' && holds(INPUTS, role));
    const control = input || holds(ACTIONS, type) || (typeof role === 'string' && holds(ACTIONS, role))
      || block.interactive === true;
    const bound = binding !== undefined || type === 'field-bound';
    // Web draws the legacy text slot first, then the action's label. Other surfaces keep their own rules.
    const label = surface === 'web' && typeof block.text !== 'string' ? labelWords(type, block.label) : block.label;
    const named = text(label) || text(block.ariaLabel);

    if (bound) {
      const key = field(binding, 'field');
      if (!fieldPath(key)) report('binding-path', 'Give the binding a valid field key.', id);
      else if (fields && !apply(mapHas, fields, [key]))
        report('binding-field', 'Declare this field in the field schema.', id);
      checkBindingFlags(block, input, fields && apply(mapGet, fields, [key]), report);
    }
    if (input && bound) {
      if (!named) report('unlabelled-bound-input', 'Give this bound input a label.', id);
    } else if (control && !named && !text(block.text)) {
      report('unlabelled-control', 'Give this control an accessible label.', id);
    }
    if (type === 'heading' || role === 'heading' || typeof block.heading === 'string')
      checkHeading(projectCopy(block, root), outline, report);
    if ((holds(MEDIA, type) || (typeof role === 'string' && holds(MEDIA, role)) || field(binding, 'mode') === 'media')
      && !hasMediaDescription(projectCopy(block, root))) {
      report('missing-alt', 'Describe this media using alt text or a description.', id);
    }
    checkKeyboard(block, control, order, report);
  });
  if (requireH1 && !outline.sawH1) report('missing-h1', 'Start the outline with a level-one heading.');

  apply(sort, issues, [(/** @type {Issue} */ a, /** @type {Issue} */ b) => compareIds(a.blockId, b.blockId)
    || compare(a.code, b.code) || compare(a.message, b.message)]);
  return { ok: issues.length === 0, surface: /** @type {Surface} */ (surface), issues };
}
