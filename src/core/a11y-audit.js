import { fieldPath, isRecord, projectBlock } from '../model/binding.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').FieldSchema & { readonly?: boolean, readOnly?: boolean }} Field */
/** @typedef {'web' | 'mail' | 'tui'} Surface */
/** @typedef {{ surface?: Surface, requireH1?: boolean, schema?: { fields: readonly Field[] } }} Options */
/** @typedef {{ code: string, severity: 'error', blockId: string | null, message: string }} Issue */
/** @typedef {(code: string, message: string, blockId?: string | null) => void} Report */
/** @typedef {{ level: number, sawH1: boolean }} Outline */
/** @typedef {{ highest: number, sawNatural: boolean }} TabOrder */

const SURFACES = new Set(['web', 'mail', 'tui']);
const MEDIA = new Set(['figure', 'image', 'img', 'media', 'video', 'audio', 'embed']);
const INPUTS = new Set(['input', 'textarea', 'select', 'textbox', 'checkbox', 'radio',
  'switch', 'toggle', 'slider', 'combobox', 'spinbutton', 'searchbox']);
const ACTIONS = new Set(['action', 'button', 'link', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);
const GENERIC_MEDIA = /^(?:an? |the )?(?:image|picture|photo|figure|media|graphic|video|audio)(?: of)?$/i;
const ALT_PLACEHOLDER = /^(?:alt text|description|placeholder|untitled|n\/?a)$/i;
const MEDIA_FILE = /^\S+\.(?:avif|gif|jpe?g|png|svg|webp|mp3|mp4|ogg|wav|webm)(?:[?#]\S*)?$/i;
const MEDIA_URL = /^(?:[a-z][a-z\d+.-]*:\S|\/\/|\.{0,2}\/)/i;

/** @param {unknown} value */
function text(value) {
  return typeof value === 'string' ? value.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim() : '';
}

/** @param {unknown} value */
const meaningfulText = (value) => /[\p{L}\p{N}]/u.test(text(value));

/** @param {string} a @param {string} b */
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** @param {unknown} list @param {Report} report @param {string | null} [parent] @returns {Generator<Block>} */
function* inReadingOrder(list, report, parent = null) {
  if (!Array.isArray(list)) {
    report('invalid-blocks', 'Provide a block list.', parent);
    return;
  }
  if (parent === null && !list.length) report('invalid-blocks', 'Provide at least one block.');
  for (const block of list) {
    if (!isRecord(block) || !text(block.id) || !text(block.type)) {
      report('invalid-block', 'Each block needs an id and a type.', parent);
      continue;
    }
    yield /** @type {Block} */ (block);
    if (block.blocks !== undefined) yield* inReadingOrder(block.blocks, report, String(block.id));
  }
}

/** @param {Block} block @param {Outline} outline @param {Report} report */
function checkHeading(block, outline, report) {
  const { id, heading, level = 2 } = block;
  if (!meaningfulText(heading ?? block.text ?? block.content))
    report('empty-heading', 'Give the heading text.', id);
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6) {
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

/** @param {Block} block */
function hasMediaDescription(block) {
  const sources = [block, block.content, block.child].filter(isRecord);
  const src = sources.map((source) => text(source.src));
  return sources.some((source) => [source.alt, source.description].some((value) => {
    const description = text(value);
    const words = description.replace(/[^\p{L}\p{N}/]+/gu, ' ').trim();
    return meaningfulText(words) && !GENERIC_MEDIA.test(words) && !ALT_PLACEHOLDER.test(words)
      && !MEDIA_URL.test(description) && !MEDIA_FILE.test(description) && !src.includes(description);
  }));
}

/** @param {Block} block @param {boolean} control @param {TabOrder} order @param {Report} report */
function checkKeyboard(block, control, order, report) {
  const { id, disabled, focusable, keyboardReachable, tabIndex = block.tabindex } = block;
  if (block.focusTrap === true) report('focus-trap', 'KEY-1 requires a keyboard way to leave this block.', id);
  if (disabled === true) return;
  if (tabIndex !== undefined && (typeof tabIndex !== 'number' || !Number.isSafeInteger(tabIndex))) {
    report('invalid-tab-index', 'KEY-1 requires an integer tab index.', id);
    return;
  }
  const index = /** @type {number | undefined} */ (tabIndex) ?? 0;
  if (index < 0 || focusable === false || keyboardReachable === false) {
    if (control) report('keyboard-unreachable', 'KEY-1 requires this control to be keyboard reachable.', id);
    return;
  }
  if (index > 0) {
    if (order.sawNatural || index < order.highest)
      report('tab-order', 'KEY-1 requires tab stops to follow block reading order.', id);
    order.highest = Math.max(order.highest, index);
  } else if (control || tabIndex === 0 || focusable === true) {
    order.sawNatural = true;
  }
}

/** @param {Block} block @param {boolean} input @param {Field | undefined} field @param {Report} report */
function checkBindingFlags(block, input, field, report) {
  const { id, binding } = block;
  const flags = isRecord(binding) ? binding : {};
  const locks = [block.readonly, block.readOnly, flags.readonly, flags.readOnly].filter((v) => v !== undefined);
  const required = [block.required, flags.required].filter((v) => v !== undefined);
  const locked = locks.includes(true);
  const mandatory = required.includes(true);
  if (locks.some((flag) => flag !== locked)) {
    report('binding-readonly', 'Use consistent boolean readonly flags for this binding.', id);
  } else if (input && (field?.readonly ?? field?.readOnly) === true && !locked) {
    report('binding-readonly', 'Expose this field as readonly.', id);
  }
  if (required.some((flag) => flag !== mandatory)) {
    report('binding-required', 'Use consistent boolean required flags for this binding.', id);
  } else if (input && locked && mandatory) {
    report('binding-required', 'Remove the required flag from this readonly input.', id);
  } else if (input && !locked && field?.required !== undefined && field.required !== mandatory) {
    report('binding-required', 'Match the required flag in the field schema.', id);
  }
}

/**
 * Audit the supplied view's doc.blocks tree in reading order. Bound values are read from the root record.
 * Pass schema to check field declarations as well as binding keys. With requireH1, the outline must start
 * with exactly one H1. Keyboard checks use the view's declared focusTrap, keyboardReachable, and tabIndex.
 * Issues are sorted by block id, code, and message. A null block id marks a document-wide finding.
 * @param {unknown} doc @param {Options} [opts]
 * @returns {{ ok: boolean, surface: Surface, issues: Issue[] }}
 */
export function auditUniversalA11y(doc, { surface = 'web', requireH1 = false, schema } = {}) {
  if (!SURFACES.has(surface)) throw new RangeError('Use the web, mail, or tui surface.');
  /** @type {Issue[]} */ const issues = [];
  /** @type {Report} */
  const report = (code, message, blockId = null) => { issues.push({ code, severity: 'error', blockId, message }); };
  /** @type {Outline} */ const outline = { level: 0, sawH1: false };
  /** @type {TabOrder} */ const order = { highest: 0, sawNatural: false };
  const root = isRecord(doc) ? doc : {};
  const fields = schema && new Map(schema.fields.map((field) => [field.name, field]));

  if (root.focusTrap === true) report('focus-trap', 'KEY-1 requires a keyboard way to leave this view.');
  for (const block of inReadingOrder(root.blocks, report)) {
    const { id, type, role, binding } = block;
    const input = INPUTS.has(type) || (typeof role === 'string' && INPUTS.has(role));
    const control = input || ACTIONS.has(type) || (typeof role === 'string' && ACTIONS.has(role))
      || block.interactive === true;
    const bound = binding !== undefined || type === 'field-bound';
    const named = text(block.label) || text(block.ariaLabel);

    if (bound) {
      const key = binding?.field;
      if (!fieldPath(key)) report('binding-path', 'Give the binding a valid field key.', id);
      else if (fields && !fields.has(key)) report('binding-field', 'Declare this field in the field schema.', id);
      checkBindingFlags(block, input, fields?.get(key), report);
    }
    if (input && bound) {
      if (!named) report('unlabelled-bound-input', 'Give this bound input a label.', id);
    } else if (control && !named && !text(block.text)) {
      report('unlabelled-control', 'Give this control an accessible label.', id);
    }
    if (type === 'heading' || role === 'heading' || typeof block.heading === 'string')
      checkHeading(projectBlock(block, root), outline, report);
    if ((MEDIA.has(type) || (typeof role === 'string' && MEDIA.has(role)) || binding?.mode === 'media')
      && !hasMediaDescription(projectBlock(block, root))) {
      report('missing-alt', 'Describe this media using alt text or a description.', id);
    }
    checkKeyboard(block, control, order, report);
  }
  if (requireH1 && !outline.sawH1) report('missing-h1', 'Start the outline with a level-one heading.');

  issues.sort((a, b) => compare(a.blockId ?? '', b.blockId ?? '') || compare(a.code, b.code)
    || compare(a.message, b.message));
  return { ok: issues.length === 0, surface, issues };
}
