// The blocks side of field-schema.js: blocks it has read as JSON (field-schema-read.js) are indexed, retargeted to
// a field and rewritten here, by their own data only. A block left as it was goes back as the caller's own object.
import { bindingFinding, fieldPath, projectBlock, resolveBlockValue } from '../model/binding.js';
import { accepts, textType, tighter } from './field-schema-check.js';
import {
  at, clone, copyRecord, fail, has, isList, isRecord, keys, push, put, record, table, text,
} from './field-schema-data.js';
import { BAD } from './field-schema-read.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('./field-schema-data.js').Table<unknown>} Edits */

/** A snapshot of ours as a block for binding.js. @param {unknown} value */
export const asBlock = (value) => /** @type {BindingBlock} */ (value);
/** A snapshot of ours as a schema for binding.js. @param {unknown} value */
export const asSchema = (value) => /** @type {DocSchema} */ (value);

const MODES = Object.freeze({ __proto__: null, portableDoc: 'rich', image: 'media', url: 'link', number: 'value',
  boolean: 'value' });

/** Each block by its ID, nested blocks included, in document order. @param {unknown} blocks */
export function indexBlocks(blocks) {
  if (blocks === BAD) fail('data', 'invalid JSON');
  /** @type {import('./field-schema-data.js').Table<Record<string, unknown>>} */ const index = table();
  /** @param {unknown} list */
  function walk(list) {
    if (!isList(list)) fail('blocks', 'invalid blocks');
    for (let i = 0; i < list.length; i++) {
      const block = list[i], id = at(block, 'id');
      if (!isRecord(block) || typeof id !== 'string' || !id || typeof at(block, 'type') !== 'string')
        fail('block', 'invalid block');
      if (index.has(id)) fail('block-id', 'duplicate id');
      index.set(id, block);
      if (has(block, 'blocks')) walk(at(block, 'blocks'));
    }
  }
  walk(blocks);
  return index;
}

/** The block's own content as a value of `from`'s type. @param {unknown} block @param {unknown} from */
export function inlineValue(block, from) {
  const type = at(from, 'type'), local = copyRecord(block, 'binding');
  if (type === 'image') {
    const content = at(local, 'content'), alt = at(local, 'alt');
    if (content !== undefined && content !== null) return content;
    if (alt === undefined) return at(local, 'src');
    const pair = record();
    put(pair, 'src', at(local, 'src'));
    put(pair, 'alt', alt);
    return pair;
  }
  const value = type === 'url' ? at(local, 'href') : type === 'portableDoc' ? at(local, 'content') : undefined;
  return value ?? resolveBlockValue(asBlock(local), record()) ?? at(at(block, 'binding'), 'fallback');
}

/** @param {string} line */
function richDoc(line) {
  const doc = record(), item = record(), blocks = [];
  put(item, 'type', 'text');
  put(item, 'text', line);
  push(blocks, item);
  put(doc, 'blocks', blocks);
  return doc;
}

/** The block bound to `to` in place of `from`, its value carried over or the decision's; none when it cannot be.
 * @param {unknown} block @param {unknown} from @param {unknown} to @param {unknown} schema @param {unknown} [decision]
 * @returns {unknown} */
export function retarget(block, from, to, schema, decision) {
  if (!to) return;
  const type = at(to, 'type'), name = at(to, 'name'), was = at(from, 'type');
  const changed = was !== type, rich = textType(was) && type === 'portableDoc';
  const replace = has(decision, 'value');
  if (changed && !replace && !rich && !(textType(type) && (textType(was) || was === 'url'))) return;
  const binding = copyRecord(at(block, 'binding'));
  put(binding, 'field', name);
  if (changed && (at(binding, 'mode') || rich)) put(binding, 'mode', at(MODES, text(type)) ?? 'text');
  const next = copyRecord(block);
  put(next, 'binding', binding);
  if (bindingFinding(asBlock(next), asSchema(schema), 'binding')) return;
  let value = replace ? at(decision, 'value') : inlineValue(block, from);
  if (rich && !replace && typeof value === 'string') value = richDoc(value);
  if ((replace || value !== undefined) && (decision || changed || tighter(from, to)) && !accepts(to, value)) return;
  if ((rich || replace) && value !== undefined) {
    const parts = fieldPath(name);
    /** @type {unknown} */ let doc = value;
    for (let i = parts.length - 1; i >= 0; i--) {
      const wrap = record();
      put(wrap, parts[i], doc);
      doc = wrap;
    }
    return projectBlock(asBlock(next), /** @type {Record<string, unknown>} */ (doc));
  }
  return !changed && at(from, 'name') === name ? block : next;
}

/** Each block, its edit in its place; a block left as it was is the caller's own. @param {unknown[]} list
 * @param {Edits} edits @param {(value: object) => unknown} origin @returns {unknown[]} */
export function rewrite(list, edits, origin) {
  const blocks = [];
  for (let i = 0; i < list.length; i++) {
    const block = list[i], id = at(block, 'id'), next = edits.has(id) ? edits.get(id) : block;
    if (!at(block, 'blocks')) {
      push(blocks, clone(next, origin));
      continue;
    }
    const copy = {}, names = keys(next);
    for (let k = 0; k < names.length; k++) put(copy, names[k], clone(at(next, names[k]), origin));
    put(copy, 'blocks', rewrite(/** @type {unknown[]} */ (at(block, 'blocks')), edits, origin));
    push(blocks, copy);
  }
  return blocks;
}
