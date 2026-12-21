// Mail or TUI block data audited against the Web document it projects, beside page code that may replace an Array,
// String, Set, Map or Object member. The document, the projection, the options and the schema are read as own data
// once per call through one shared reader (surface-parity-read.js): a getter never runs, no prototype supplies a value,
// and an unreadable object is a finding, never a raw TypeError. Every built-in is taken at load; loops are indexed and
// nothing is spread, destructured from caller data or iterated, so a replaced Symbol.iterator decides nothing.
import { fieldPath } from '../model/binding.js';
import { bindingModes, holds } from './surface-parity-modes.js';
import {
  ancestors, answers, append, apply, EMPTY, isInteger, max, newRecord, nonEmpty, put, reader,
} from './surface-parity-read.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('./surface-parity-read.js').Data} Data */
/** @typedef {import('./surface-parity-read.js').Reader} Reader */
/** @typedef {{ block: Data, path: string }} Entry */
/** @typedef {{ order: Entry[], ids: Record<string, Entry> }} Index */
/** @typedef {(code: string, path: string, message: string) => void} Report */
/** @typedef {{ read: Reader, steps: number, over: boolean, texts: ReturnType<typeof answers> }} Walk */

/** @type {Record<string, true>} */
const MEDIA = { __proto__: null, figure: true, image: true, media: true, video: true, audio: true, embed: true };
// How deep sections and text may nest, and how many steps one call may walk, so shared chains always end.
const DEPTH = 256, STEPS = 100000;

/** @param {Walk} walk @param {unknown} input @param {string} root @param {Report} report @returns {Index} */
function indexBlocks(walk, input, root, report) {
  /** @type {Index} */ const index = { order: [], ids: newRecord() };
  const open = ancestors();
  /** @param {unknown} list @param {string} path @param {number} depth */
  function visit(list, path, depth) {
    const blocks = walk.read.list(list);
    if (blocks === null) {
      report('block-list', path, 'An ordered block list is required');
      return;
    }
    const shared = /** @type {object} */ (list);
    if (open.has(shared) || depth > DEPTH) {
      report('block-nesting', path, 'The block list nests inside itself or too deep');
      return;
    }
    open.add(shared);
    for (let i = 0; i < blocks.length; i++) {
      const at = `${path}[${i}]`, block = walk.read.data(blocks[i]);
      if (++walk.steps > STEPS) {
        report('block-nesting', at, 'The block lists hold too many blocks to check');
        break;
      }
      if (block === null || !nonEmpty(block.type)) {
        report('block-shape', at, 'A block needs a type');
      } else if (block.type === 'section') {
        visit(block.blocks, `${at}.blocks`, depth + 1);
      } else if (!nonEmpty(block.id)) {
        report('block-id', at, 'A block needs a stable ID');
      } else if (index.ids[block.id] !== undefined) {
        report('duplicate-block', at, 'The block ID already appears in this list');
      } else {
        const entry = { block, path: at };
        put(index.ids, block.id, entry);
        append(index.order, entry);
      }
    }
    open.drop(shared);
  }
  visit((walk.read.data(input) ?? EMPTY).blocks, `${root}.blocks`, 0);
  return index;
}

/** @param {Walk} walk @param {Entry} source @param {Entry | undefined} target @param {unknown} schema
 * @param {Report} report */
function checkBinding(walk, source, target, schema, report) {
  const field = (walk.read.data(source.block.binding) ?? EMPTY).field;
  if (!fieldPath(field)) {
    report('binding-path', `${source.path}.binding.field`, 'The Web binding needs a safe field path');
    return false;
  }
  if (!target?.block.binding) {
    report('binding-missing', `${target?.path ?? source.path}.binding`,
      `The projection is missing the binding for ${field}`);
    return false;
  }
  if ((walk.read.data(target.block.binding) ?? EMPTY).field !== field) {
    report('binding-field', `${target.path}.binding.field`, `The projection must retain the field name ${field}`);
    return false;
  }
  const webModes = bindingModes(walk.read, source.block, schema);
  const targetModes = bindingModes(walk.read, target.block, schema);
  let kept = webModes.length > 0;
  for (let i = 0; kept && i < webModes.length; i++) kept = holds(targetModes, webModes[i]);
  if (!kept) {
    report('binding-mode', `${target.path}.binding`, `The projection needs a compatible binding mode for ${field}`);
    return false;
  }
  return true;
}

/** @param {Walk} walk @param {Data} block */
function isMedia(walk, block) {
  return (typeof block.type === 'string' && MEDIA[block.type] === true)
    || (walk.read.data(block.binding) ?? EMPTY).mode === 'media';
}

/** @param {Walk} walk @param {Data} block @returns {unknown} */
function blockText(walk, block) {
  if (block.type === 'heading') return block.heading ?? block.text ?? block.content;
  if (isMedia(walk, block)) return block.caption ?? block.text;
  if (block.type === 'action' || block.type === 'link' || block.type === 'button') return block.text ?? block.label;
  return block.text ?? block.content;
}

/** PortableDoc text can be stored as nested blocks or inline content. A value met inside itself has none there.
 * Every visit, a string's too, spends one of the call's steps; past them, or deeper than DEPTH, the walk stops and
 * marks the call `over`, which the audit reports. A node's answer is kept once known without a cycle cut below it,
 * so a shared chain is walked once and answers the same on every path.
 * @param {Walk} walk @param {unknown} value @returns {boolean} */
function hasText(walk, value) {
  const open = ancestors();
  let cuts = 0;
  /** @param {unknown} at @param {number} depth @returns {boolean} */
  function visit(at, depth) {
    if (walk.over || ++walk.steps > STEPS || depth > DEPTH) {
      walk.over = true;
      return false;
    }
    if (at === null || typeof at !== 'object') return nonEmpty(at);
    const known = walk.texts.get(at);
    if (known !== undefined) return known;
    if (open.has(at)) {
      cuts += 1;
      return false;
    }
    const items = walk.read.list(at), data = walk.read.data(at), before = cuts;
    open.add(at);
    let found = false;
    for (let i = 0; items && !found && !walk.over && i < items.length; i++) found = visit(items[i], depth + 1);
    if (data) found = visit(data.text ?? data.content ?? data.blocks, depth + 1);
    open.drop(at);
    if (found || (cuts === before && !walk.over)) walk.texts.set(at, found);
    return found;
  }
  return visit(value, 0);
}

/** @param {Walk} walk @param {Data} block */
function hasMediaFallback(walk, block) {
  const child = walk.read.data(block.child) ?? EMPTY, content = walk.read.data(block.content) ?? EMPTY;
  return nonEmpty(block.alt ?? child.alt ?? content.alt) || nonEmpty(block.fallback);
}

/** @param {Walk} walk @param {Entry | undefined} source @param {Entry} target @param {Report} report */
function checkContent(walk, source, target, report) {
  const block = target.block, path = target.path;
  if (source?.block.type === 'heading' && block.type !== 'heading') {
    report('heading-missing', path, 'The Web heading must remain a heading in the projection');
  }
  if (source && hasText(walk, blockText(walk, source.block)) && !hasText(walk, blockText(walk, block))
    && !nonEmpty(block.fallback)) report('text-erased', path, 'The projection erased the Web block text');
  if ((isMedia(walk, block) || (source && isMedia(walk, source.block))) && !hasMediaFallback(walk, block)) {
    report('media-fallback', path, 'The projection needs a non-empty alt or fallback descriptor');
  }
}

/**
 * Audit Mail or TUI block data in emitted reading order. Each renderable block keeps its Web ID.
 * Section wrappers contribute their children in order. A projected fallback is an explicit display string.
 * A supplied schema resolves implicit modes; otherwise the projection must accept every possible Web mode.
 * Every argument is read as own data once per call; an unreadable one is a finding.
 * @param {unknown} webDoc A PortableDoc or section with a blocks array.
 * @param {string} targetSurface mail or tui.
 * @param {unknown} targetProjection An ordered blocks array on the projection object.
 * @param {{ schema?: DocSchema }} [opts]
 */
export function auditSurfaceParity(webDoc, targetSurface, targetProjection, opts) {
  /** @type {Walk} */ const walk = { read: reader(), steps: 0, over: false, texts: answers() };
  const schema = (walk.read.data(opts) ?? EMPTY).schema;
  /** @type {Finding[]} */ const issues = [];
  /** @type {Report} */
  const report = (code, path, message) => { append(issues, { code, path, message }); };
  if (targetSurface !== 'mail' && targetSurface !== 'tui') {
    report('surface', 'surface', 'The target surface must be mail or tui');
  }

  const web = indexBlocks(walk, webDoc, 'web', report);
  const target = indexBlocks(walk, targetProjection, 'target', report);
  if (!web.order.length) report('empty-web', 'web.blocks', 'The Web input must have at least one renderable block');
  /** @type {Record<string, number>} */ const positions = newRecord();
  for (let i = 0; i < web.order.length; i++) put(positions, /** @type {string} */ (web.order[i].block.id), i);
  let greatestPosition = -1, previousHeading = 0, matchedBlocks = 0, headings = 0;

  for (let i = 0; i < target.order.length; i++) {
    const entry = target.order[i], block = entry.block, path = entry.path, id = /** @type {string} */ (block.id);
    const position = positions[id];
    if (position === undefined) {
      report('orphan-block', path, 'The projection block has no Web counterpart');
    } else {
      matchedBlocks += 1;
      if (position < greatestPosition) report('reading-order', path, 'This block follows a later Web block');
      greatestPosition = apply(max, undefined, [greatestPosition, position]);
    }

    if (block.type === 'heading') {
      headings += 1;
      if (!hasText(walk, blockText(walk, block))) report('heading-empty', path, 'A projected heading needs text');
      const level = block.level ?? 2;
      if (typeof level !== 'number' || !apply(isInteger, undefined, [level]) || level < 1 || level > 6) {
        report('heading-level', `${path}.level`, 'A heading level must be an integer from 1 to 6');
      } else {
        if (previousHeading && level > previousHeading + 1) {
          report('heading-skip', `${path}.level`, `The heading jumps from level ${previousHeading} to ${level}`);
        }
        previousHeading = level;
      }
    }
    checkContent(walk, web.ids[id], entry, report);
  }

  /** @type {Record<string, number>} */ const fields = newRecord();
  let boundFields = 0, lostFields = 0;
  for (let i = 0; i < web.order.length; i++) {
    const source = web.order[i], entry = target.ids[/** @type {string} */ (source.block.id)];
    if (!entry) report('missing-block', source.path, 'The Web block is missing from the projection');
    if (source.block.binding === undefined) continue;
    const field = (walk.read.data(source.block.binding) ?? EMPTY).field;
    const safe = fieldPath(field) ? /** @type {string} */ (field) : null;
    if (safe !== null && fields[safe] === undefined) {
      put(fields, safe, 0);
      boundFields += 1;
    }
    if (!checkBinding(walk, source, entry, schema, report) && safe !== null && fields[safe] === 0) {
      put(fields, safe, 1);
      lostFields += 1;
    }
  }

  if (walk.over) report('block-nesting', 'web.blocks', 'The block text nests too deep or too often to check');

  const metrics = {
    webBlocks: web.order.length, targetBlocks: target.order.length, matchedBlocks, boundFields,
    preservedFields: boundFields - lostFields, headings,
  };
  return { ok: issues.length === 0, surface: targetSurface, issues, metrics };
}
