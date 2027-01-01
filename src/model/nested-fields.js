// Project only the paths that reach a field. Keep the saved lists, column wrappers and item positions intact.
import { fieldPath, resolveBlockValue } from './binding.js';
import { push } from './binding-read.js';
import { isList, ownList, ownRecord } from './own-data.js';

/** @typedef {import('./binding.js').DocValues} Values */
/** @typedef {import('./binding.js').BindingBlock} Block */
/** @typedef {(field: string) => string} Placeholder */

export const LIST_DEPTH = 6;
const COLUMN_DEPTH = 6;

/** An inner list from a field has one item, or none. Only an unbound list reads its stored items.
 * @param {unknown} binding @param {Values} [doc] @param {Placeholder} [placeholder] */
export function fieldItems(binding, doc = {}, placeholder) {
  if (!binding) return;
  const data = ownRecord(binding);
  if (!fieldPath(data.field)) return;
  const value = resolveBlockValue({ type: 'list', id: '', binding: data }, doc) ?? placeholder?.(data.field);
  return typeof value === 'string' && value ? [value] : [];
}

/** Return the original array unless an entry changed. Only own data can supply children.
 * @param {unknown} source @param {(item: any) => unknown} visit */
function changed(source, visit) {
  if (!isList(source)) return source;
  const { items } = ownList(source);
  let different = false;
  for (let i = 0; i < items.length; i++) {
    const next = visit(items[i]);
    if (next !== items[i]) {
      different = true;
      items[i] = next;
    }
  }
  return different ? items : source;
}

/** @param {any} item @param {Values} doc @param {Placeholder} [placeholder] @param {number} [depth] */
export function displayItem(item, doc, placeholder, depth = 0) {
  if (depth >= LIST_DEPTH) return item;
  const data = ownRecord(item);
  const children = changed(data.children, child => {
    const list = ownRecord(child);
    // A list item cannot draw other block kinds. Their fields need no place in the mail checkpoint.
    if (list.type !== 'list') return list.binding ? null : child;
    const words = fieldItems(list.binding, doc, placeholder);
    if (words) {
      delete list.binding;
      return { ...list, items: words };
    }
    const items = changed(list.items, entry => displayItem(entry, doc, placeholder, depth + 1));
    return items === list.items ? child : { ...list, items };
  });
  return children === data.children ? item : { ...data, children };
}

/** The three column shapes accepted by the page. @param {any} column */
function contents(column, col = ownRecord(column)) {
  return isList(column) ? column : col.blocks ?? col.children;
}

/** A field fills the whole container with one paragraph. @param {Block} shown */
function paragraph(shown) {
  return { id: shown.id, type: 'paragraph', text: shown.content ?? shown.text };
}

/** @template {Block} B @param {B} block @param {Values} doc @param {Placeholder | undefined} placeholder
 * @param {(block: Block) => Block | undefined} show @param {number} [depth] @returns {B} */
export function displayChildren(block, doc, placeholder, show, depth = 0) {
  const data = ownRecord(block);
  if (data.type === 'list') {
    const items = changed(data.items, item => displayItem(item, doc, placeholder));
    return items === data.items ? block : { ...data, items };
  }
  if (data.type !== 'columns' || depth >= COLUMN_DEPTH) return block;
  const columns = changed(data.columns, column => {
    const col = ownRecord(column), source = contents(column, col);
    const blocks = changed(source, child => {
      const b = ownRecord(child);
      if (!fieldPath(ownRecord(b.binding).field)) return displayChildren(child, doc, placeholder, show, depth + 1);
      // Resolve once, before the catalog names the column or asks a child renderer to draw it.
      const shown = show(b);
      if (!shown) return null;
      if (b.type === 'list' || b.type === 'columns') return paragraph(shown);
      const output = { ...shown };
      delete output.binding;
      return output;
    });
    if (blocks === source) return column;
    return isList(column) ? blocks : { ...col, [col.blocks == null ? 'children' : 'blocks']: blocks };
  });
  return columns === data.columns ? block : { ...data, columns };
}

/** Email and Terminal have rows and panes for blocks. Put a projected column's blocks in reading order.
 * @param {Block} block @param {number} [depth] @returns {Block[]} */
export function columnBlocks(block, depth = 0) {
  /** @type {Block[]} */ const out = [];
  if (depth >= COLUMN_DEPTH) return out;
  const data = ownRecord(block);
  if (fieldPath(ownRecord(data.binding).field)) return [paragraph(data)];
  if (typeof data.title === 'string' && data.title) push(out, { id: data.id, type: 'paragraph', text: data.title });
  const text = data.text ?? data.content;
  if (text != null && text !== '' && text !== data.title) push(out, { id: data.id, type: 'paragraph', text });
  const columns = ownList(data.columns).items;
  for (let i = 0; i < columns.length; i++) {
    const blocks = ownList(contents(columns[i])).items;
    for (let j = 0; j < blocks.length; j++) {
      const child = ownRecord(blocks[j]);
      if (!child.type) continue;
      const add = child.type === 'columns' ? columnBlocks(child, depth + 1) : [child];
      for (let k = 0; k < add.length; k++) push(out, add[k]);
    }
  }
  return out;
}

/** Keep the column's place for its first visible block. Other rows need distinct ids even for anonymous children.
 * @param {Block[]} blocks @param {(block: Block) => Block} show */
export function readerBlocks(blocks, show) {
  /** @type {Record<string, boolean>} */ const ids = { __proto__: null };
  /** @type {Block[]} */ const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const id = ownRecord(blocks[i]).id;
    if (typeof id === 'string') ids[id] = true;
  }
  for (let at = 0; at < blocks.length; at++) {
    const block = blocks[at];
    const shown = show(block);
    if (shown === block || block?.type !== 'columns') {
      push(out, shown);
      continue;
    }
    const children = columnBlocks(shown);
    for (let i = 0; i < children.length; i++) {
      let id = block.id;
      if (i) {
        id += '-' + i;
        while (ids[id]) id += '-';
        ids[id] = true;
      }
      push(out, { ...children[i], id });
    }
  }
  return out;
}
