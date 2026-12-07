import { bindingFinding, fieldPath, isFieldType, isRecord } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';

/** @typedef {{code: string, path: string, message: string, blockId?: string}} Violation */
/** @typedef {(code: string, path: string, message: string, blockId?: string) => void} Report */

const MODES = ['text', 'rich', 'media', 'link', 'value'];
const PRIORITIES = new Map([['primary', 2], ['secondary', 1], ['tertiary', 0]]);
const SLOTS = ['title', 'subtitle', 'body', 'description', 'label', 'caption', 'alt', 'attribution',
  'summary', 'slots', 'items', 'child', 'children', 'rows', 'cells'];
const text = (value) => typeof value === 'string'
  ? value.replace(/[\u200B\uFEFF]/g, '').replace(/\s+/gu, ' ').trim() : '';
const rank = (value) => Number.isFinite(value) ? value : PRIORITIES.get(value);
const blockType = (block) => block.type ?? block.kind;
const heading = (block) => block.role === 'heading' || blockType(block) === 'heading';

function fieldsOf(schema, path, report) {
  if (schema === undefined) return new Map();
  const fields = schema?.fields;
  if (Array.isArray(fields) && [...fields].every((f) => fieldPath(f?.name) && isFieldType(f.type))) {
    const map = new Map(fields.map(({ name, type }) => [name, type]));
    if (map.size === fields.length) return map;
  }
  report('invalid-schema', path, 'Invalid schema.');
  return new Map();
}

function readRefs(node, schema, path, report) {
  const list = node.boundFieldRefs === undefined ? [] : node.boundFieldRefs;
  if (!Array.isArray(list)) report('invalid-binding', path, 'Expected a list of field refs.');
  const entries = Array.isArray(list) ? [...list] : [];
  if (node.binding !== undefined) entries.unshift(node.binding);
  const refs = new Map();
  const type = blockType(node);
  const allowed = Object.hasOwn(BLOCK_CONTRACTS, type) ? BLOCK_CONTRACTS[type].bindingModes : MODES;
  for (const [i, entry] of entries.entries()) {
    const ref = typeof entry === 'string' && !(i === 0 && node.binding !== undefined) ? { field: entry } : entry;
    const field = ref?.field;
    const declared = schema.get(field);
    const fieldType = ref?.type ?? declared;
    const fields = [{ name: field, type: fieldType, title: field }];
    const fits = (mode) => !fieldType ||
      !bindingFinding({ id: field, type, binding: { field, mode } }, { type, fields }, path);
    const mode = ref?.mode ?? (fieldType ? allowed.find(fits) : allowed.length === 1 ? allowed[0] : undefined);
    const prior = refs.get(field);
    const next = { mode, type: fieldType ?? prior?.type, fallback: ref?.fallback ?? prior?.fallback };
    if (!fieldPath(field) || (ref?.type !== undefined && !isFieldType(ref.type)) || ref.mode === null ||
        !allowed.includes(mode) || !fits(mode) || !compatibleType(declared, fieldType) ||
        (ref.fallback !== undefined && typeof ref.fallback !== 'string') ||
        (prior && !compatibleRef(prior, next))) {
      report('invalid-binding', path, 'Incompatible field ref.');
    } else refs.set(field, next);
  }
  return refs;
}

function compatibleType(expected, actual) {
  return expected === undefined || expected === actual ||
    (['text', 'string'].includes(expected) && ['text', 'string'].includes(actual));
}

function compatibleRef(ref, next) {
  return ref.mode === next.mode && compatibleType(ref.type, next.type) &&
    (ref.fallback === undefined || ref.fallback === next.fallback);
}

function checkRefs(expected, actual, path, report, id) {
  for (const [field, ref] of expected) {
    const next = actual.get(field);
    if (!next) report('binding-lost', path, `Missing field ${field}.`, id);
    else if (!compatibleRef(ref, next)) report('binding-changed', path, `Changed binding for ${field}.`, id);
  }
}

function index(root, path, report) {
  const blocks = new Map();
  function visit(list, at, parent) {
    if (!Array.isArray(list) || (!parent && !list.length)) {
      report('invalid-blocks', at, 'Expected a block list.');
      return;
    }
    for (const [i, block] of list.entries()) {
      const path = `${at}[${i}]`;
      if (!isRecord(block) || !text(block.id) || !text(blockType(block)) || blocks.has(block.id)) {
        report('invalid-block', path, 'Expected a type and unique id.');
        continue;
      }
      const entry = { block, path, parent, index: blocks.size, end: 0 };
      blocks.set(block.id, entry);
      if (block.blocks !== undefined) visit(block.blocks, `${path}.blocks`, block.id);
      entry.end = blocks.size;
    }
  }
  visit(root.blocks, `${path}.blocks`, undefined);
  return blocks;
}

const primaryCopy = (block) => block.heading ?? block.text ?? block.content;

function copyOf(value, includeBlocks = true) {
  if (typeof value === 'string') return text(value) ? [text(value)] : [];
  if (Array.isArray(value)) {
    // Inline runs can split a word.
    if (value.every((run) => run?.type === 'text' && typeof run.text === 'string')) {
      return copyOf(value.map((run) => run.text).join(''));
    }
    return value.flatMap((item) => copyOf(item));
  }
  if (!isRecord(value)) return [];
  const slots = SLOTS.map((key) => value[key]);
  return [primaryCopy(value), ...slots, value.media, value.action, includeBlocks && value.blocks]
    .flatMap((slot) => copyOf(slot));
}

function checkCopy(source, target, path, report) {
  const remaining = copyOf(target, false).map((part) => ` ${part} `);
  const required = copyOf(source, false).sort((a, b) => b.length - a.length);
  for (const part of required) {
    const needle = ` ${part} `;
    const index = remaining.findIndex((value) => value.includes(needle));
    if (index < 0) report('text-lost', path, 'Source copy is missing.', source.id);
    else remaining[index] = remaining[index].replace(needle, '  ');
  }
}

function readLedger(rows, blocks, report) {
  const covered = new Set();
  const path = 'candidate.adaptations';
  if (!Array.isArray(rows)) report('missing-adaptations', path, 'Missing adaptations ledger.');
  else for (const [i, row] of rows.entries()) {
    if (blocks.has(row?.blockId) && text(row.kind) && text(row.reason)) covered.add(row.blockId);
    else report('invalid-adaptation', `${path}[${i}]`, 'Expected a block id, kind and reason.');
  }
  return covered;
}

function sameLayout(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  return Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key) => Object.hasOwn(b, key) && sameLayout(a[key], b[key]));
}

function checkHeading({ block, path }, previous, report) {
  if (!heading(block)) return previous;
  const { level, id } = block;
  if (!/[^\s\p{Cf}\p{Cc}]/u.test(copyOf(primaryCopy(block)).join(' '))) {
    report('empty-heading', path, 'Expected visible heading text.', id);
  }
  if (!Number.isInteger(level) || level < 1 || level > 6) {
    report('invalid-heading-level', path, 'Expected a level from 1 to 6.', id);
    return previous;
  }
  if (level > previous + 1) report('skipped-heading-level', path, 'Heading skips a level.', id);
  return level;
}

function checkOrder(source, target, report) {
  const groups = new Map();
  const order = [...source.values()];
  let previous;
  for (const entry of order) {
    const { block, index, end, parent, path } = entry;
    const next = target.get(block.id);
    const priority = rank(block.priority);
    if (next && priority !== undefined && rank(next.block.priority) !== priority)
      report('priority-order', next.path, 'Author priority changed.', block.id);
    if (next && previous?.index > next.index) {
      const code = previous.priority > (priority ?? -Infinity) ? 'priority-order' : 'reading-order';
      report(code, next.path, 'Changed reading order.', block.id);
    }
    if (next) previous = { index: next.index, priority };

    const keep = block.keepTogether;
    const key = text(keep) ? `keep:${keep}` : text(block.readingGroup) ? `group:${block.readingGroup}` : undefined;
    if (key) {
      const group = groups.get(key) ?? { ids: [], keep: false, path };
      group.ids.push(block.id);
      group.keep ||= Boolean(keep);
      groups.set(key, group);
    } else if (keep === true) {
      const last = end > index + 1 || order[end]?.parent !== parent ? end : end + 1;
      groups.set(entry, { ids: order.slice(index, last).map(({ block }) => block.id), keep, path });
    }
  }
  for (const { ids, keep, path } of groups.values()) {
    const start = target.get(ids[0])?.index;
    if (keep && !ids.every((id, i) => target.get(id)?.index === start + i)) {
      report('keep-together', path, 'Broken keepTogether group.', ids[0]);
    }
  }
}

/**
 * Trees use ordered blocks with stable ids. keepTogether joins a reading group, subtree or next sibling.
 * boundFieldRefs uses names or {field, mode?, type?, fallback?}. Candidate inherits the source schema by default.
 * @param {unknown} sourceDoc @param {unknown} candidateIR @param {string} targetSurface
 * @param {{sourceSchema?: unknown}} [opts]
 * @returns {{ok: boolean, violations: Violation[]}}
 */
export function evaluateTasteTranslation(sourceDoc, candidateIR, targetSurface, opts = {}) {
  /** @type {Violation[]} */
  const violations = [];
  /** @type {Report} */
  const report = (code, path, message, blockId) => {
    violations.push({ code, path, message, ...(blockId === undefined ? {} : { blockId }) });
  };
  if (targetSurface !== 'mail' && targetSurface !== 'tui') {
    report('unsupported-surface', 'targetSurface', 'Expected Mail or TUI.');
  }
  if (!isRecord(sourceDoc) || !isRecord(candidateIR)) {
    report('invalid-tree', 'blocks', 'Expected block trees.');
    return { ok: false, violations };
  }
  if (candidateIR.surface !== undefined && candidateIR.surface !== targetSurface)
    report('surface-mismatch', 'candidate.surface', 'Wrong candidate surface.');

  const source = index(sourceDoc, 'source', report);
  const target = index(candidateIR, 'candidate', report);
  const covered = readLedger(candidateIR.adaptations, source, report);
  const sourceSchema = fieldsOf(opts?.sourceSchema ?? sourceDoc.schema, 'source.schema', report);
  const targetSchema = candidateIR.schema === undefined
    ? sourceSchema : fieldsOf(candidateIR.schema, 'candidate.schema', report);
  checkRefs(readRefs(sourceDoc, sourceSchema, 'source', report),
    readRefs(candidateIR, targetSchema, 'candidate', report), 'candidate.boundFieldRefs', report, undefined);
  let level = 0;
  for (const entry of target.values()) level = checkHeading(entry, level, report);
  for (const { block, parent, path } of source.values()) {
    const next = target.get(block.id);
    const refs = readRefs(block, sourceSchema, path, report);
    if (!next) {
      report('block-lost', path, 'A source block is missing.', block.id);
      continue;
    }
    checkRefs(refs, readRefs(next.block, targetSchema, next.path, report), next.path, report, block.id);
    if (heading(block) && !heading(next.block)) report('heading-lost', next.path, 'Heading lost.', block.id);
    checkCopy(block, next.block, next.path, report);
    const changed = blockType(block) !== blockType(next.block) || parent !== next.parent ||
      typeof primaryCopy(block) !== typeof primaryCopy(next.block) ||
      ['layout', 'presentation', 'variant', 'level'].some((key) => !sameLayout(block[key], next.block[key]));
    if (changed && !covered.has(block.id))
      report('unexplained-adaptation', next.path, 'Adaptation lacks a rationale.', block.id);
  }
  checkOrder(source, target, report);
  return { ok: violations.length === 0, violations };
}

/**
 * @template Source, Candidate, Fallback
 * @param {Source} sourceDoc @param {Candidate} candidateIR @param {string} targetSurface
 * @param {(source: Source, surface: string) => Fallback} deterministicFallbackFn
 */
export function translateWithTasteOrFallback(sourceDoc, candidateIR, targetSurface, deterministicFallbackFn) {
  const { ok, violations } = evaluateTasteTranslation(sourceDoc, candidateIR, targetSurface);
  return ok ? { ir: candidateIR, usedFallback: false, violations }
    : { ir: deterministicFallbackFn(sourceDoc, targetSurface), usedFallback: true, violations };
}
