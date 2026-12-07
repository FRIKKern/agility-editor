import { bindingFinding, fieldPath, isRecord } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').FieldBinding} FieldBinding */
/** @typedef {import('../model/binding.js').FieldSchema} FieldSchema */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ block: BindingBlock, path: string }} Entry */
/** @typedef {(code: string, path: string, message: string) => void} Report */

// Each mode has a representative field type for validation when the caller has no schema.
/** @type {[NonNullable<FieldBinding['mode']>, FieldSchema['type']][]} */
const MODE_TYPES = [
  ['text', 'string'], ['rich', 'portableDoc'], ['media', 'image'], ['link', 'url'], ['value', 'number'],
];
const MEDIA = new Set(['figure', 'image', 'media', 'video', 'audio', 'embed']);

/** @param {unknown} value @returns {value is string} */
function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** @param {unknown} input @param {string} root @param {Report} report @returns {Map<string, Entry>} */
function indexBlocks(input, root, report) {
  /** @type {Map<string, Entry>} */
  const entries = new Map();

  /** @param {unknown} blocks @param {string} path */
  function visit(blocks, path) {
    if (!Array.isArray(blocks)) {
      report('block-list', path, 'An ordered block list is required');
      return;
    }
    for (const [index, block] of blocks.entries()) {
      const at = `${path}[${index}]`;
      if (!isRecord(block) || !nonEmpty(block.type)) {
        report('block-shape', at, 'A block needs a type');
      } else if (block.type === 'section') {
        visit(block.blocks, `${at}.blocks`);
      } else if (!nonEmpty(block.id)) {
        report('block-id', at, 'A block needs a stable ID');
      } else if (entries.has(block.id)) {
        report('duplicate-block', at, 'The block ID already appears in this list');
      } else {
        entries.set(block.id, { block: /** @type {BindingBlock} */ (block), path: at });
      }
    }
  }

  visit(isRecord(input) ? input.blocks : undefined, `${root}.blocks`);
  return entries;
}

/** @param {BindingBlock} block @param {DocSchema | undefined} schema */
function bindingModes(block, schema) {
  const { binding, type } = block;
  const contract = Object.hasOwn(BLOCK_CONTRACTS, type) ? BLOCK_CONTRACTS[type] : undefined;
  return MODE_TYPES.flatMap(([mode, fieldType]) => {
    if (binding.mode !== undefined && binding.mode !== mode) return [];
    if (contract?.bindingModes.length && !contract.bindingModes.includes(mode)) return [];
    const fields = schema ?? { type: '', fields: [{ name: binding.field, type: fieldType, title: '' }] };
    const candidate = { ...block, binding: { ...binding, mode } };
    return bindingFinding(candidate, fields, 'binding') ? [] : [mode];
  });
}

/** @param {Entry} source @param {Entry | undefined} target
 * @param {DocSchema | undefined} schema @param {Report} report
 */
function checkBinding(source, target, schema, report) {
  const field = source.block.binding?.field;
  if (!fieldPath(field)) {
    report('binding-path', `${source.path}.binding.field`, 'The Web binding needs a safe field path');
    return false;
  }
  if (!target?.block.binding) {
    report('binding-missing', `${target?.path ?? source.path}.binding`,
      `The projection is missing the binding for ${field}`);
    return false;
  }
  if (target.block.binding.field !== field) {
    report('binding-field', `${target.path}.binding.field`, `The projection must retain the field name ${field}`);
    return false;
  }
  const webModes = bindingModes(source.block, schema);
  const targetModes = bindingModes(target.block, schema);
  if (webModes.length === 0 || !webModes.every((mode) => targetModes.includes(mode))) {
    report('binding-mode', `${target.path}.binding`, `The projection needs a compatible binding mode for ${field}`);
    return false;
  }
  return true;
}

/** @param {BindingBlock} block */
function isMedia(block) {
  return MEDIA.has(block.type) || block.binding?.mode === 'media';
}

/** @param {BindingBlock} block @returns {unknown} */
function blockText(block) {
  if (block.type === 'heading') return block.heading ?? block.text ?? block.content;
  if (isMedia(block)) return block.caption ?? block.text;
  if (block.type === 'action' || block.type === 'link' || block.type === 'button') {
    return block.text ?? block.label;
  }
  return block.text ?? block.content;
}

/** PortableDoc text can be stored as nested blocks or inline content. @param {unknown} value @returns {boolean} */
function hasText(value) {
  if (Array.isArray(value)) return value.some(hasText);
  if (isRecord(value)) return hasText(value.text ?? value.content ?? value.blocks);
  return nonEmpty(value);
}

/** @param {BindingBlock} block */
function hasMediaFallback(block) {
  const childAlt = isRecord(block.child) ? block.child.alt : undefined;
  const contentAlt = isRecord(block.content) ? block.content.alt : undefined;
  return nonEmpty(block.alt ?? childAlt ?? contentAlt) || nonEmpty(block.fallback);
}

/** @param {Entry | undefined} source @param {Entry} target @param {Report} report */
function checkContent(source, target, report) {
  const { block, path } = target;
  if (source?.block.type === 'heading' && block.type !== 'heading') {
    report('heading-missing', path, 'The Web heading must remain a heading in the projection');
  }
  if (source && hasText(blockText(source.block)) && !hasText(blockText(block)) && !nonEmpty(block.fallback)) {
    report('text-erased', path, 'The projection erased the Web block text');
  }
  if ((isMedia(block) || (source && isMedia(source.block))) && !hasMediaFallback(block)) {
    report('media-fallback', path, 'The projection needs a non-empty alt or fallback descriptor');
  }
}

/**
 * Audit Mail or TUI block data in emitted reading order. Each renderable block keeps its Web ID.
 * Section wrappers contribute their children in order. A projected fallback is an explicit display string.
 * A supplied schema resolves implicit modes; otherwise the projection must accept every possible Web mode.
 * @param {unknown} webDoc A PortableDoc or section with a blocks array.
 * @param {string} targetSurface mail or tui.
 * @param {unknown} targetProjection An ordered blocks array on the projection object.
 * @param {{ schema?: DocSchema }} [opts]
 */
export function auditSurfaceParity(webDoc, targetSurface, targetProjection, { schema } = {}) {
  /** @type {Finding[]} */
  const issues = [];
  /** @type {Report} */
  const report = (code, path, message) => { issues.push({ code, path, message }); };
  if (targetSurface !== 'mail' && targetSurface !== 'tui') {
    report('surface', 'surface', 'The target surface must be mail or tui');
  }

  const web = indexBlocks(webDoc, 'web', report);
  const target = indexBlocks(targetProjection, 'target', report);
  if (!web.size) report('empty-web', 'web.blocks', 'The Web input must have at least one renderable block');
  const positions = new Map(Array.from(web.keys(), (id, index) => [id, index]));
  let greatestPosition = -1;
  let previousHeading = 0;
  let matchedBlocks = 0;
  let headings = 0;

  for (const [id, entry] of target) {
    const { block, path } = entry;
    const position = positions.get(id);
    if (position === undefined) {
      report('orphan-block', path, 'The projection block has no Web counterpart');
    } else {
      matchedBlocks += 1;
      if (position < greatestPosition) report('reading-order', path, 'This block follows a later Web block');
      greatestPosition = Math.max(greatestPosition, position);
    }

    if (block.type === 'heading') {
      headings += 1;
      if (!hasText(blockText(block))) report('heading-empty', path, 'A projected heading needs text');
      const level = block.level ?? 2;
      if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6) {
        report('heading-level', `${path}.level`, 'A heading level must be an integer from 1 to 6');
      } else {
        if (previousHeading && level > previousHeading + 1) {
          report('heading-skip', `${path}.level`, `The heading jumps from level ${previousHeading} to ${level}`);
        }
        previousHeading = level;
      }
    }
    checkContent(web.get(id), entry, report);
  }

  const boundFields = new Set();
  const lostFields = new Set();
  for (const [id, source] of web) {
    const entry = target.get(id);
    if (!entry) report('missing-block', source.path, 'The Web block is missing from the projection');
    if (source.block.binding === undefined) continue;
    const field = source.block.binding?.field;
    if (fieldPath(field)) boundFields.add(field);
    if (!checkBinding(source, entry, schema, report) && fieldPath(field)) lostFields.add(field);
  }

  const metrics = {
    webBlocks: web.size,
    targetBlocks: target.size,
    matchedBlocks,
    boundFields: boundFields.size,
    preservedFields: boundFields.size - lostFields.size,
    headings,
  };
  return { ok: issues.length === 0, surface: targetSurface, issues, metrics };
}
