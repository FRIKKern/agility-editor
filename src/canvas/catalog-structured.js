// Structured alternatives to plain prose. Both writers consume these nodes, including native figures
// and the same depth-limited nested blocks used by galleries and steps.
import { cardFields } from '../model/card-actions.js';
import { cardWords, hasText } from '../model/block-words.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { safeActionUrl } from '../model/page-url.js';
import { shortLabel } from '../model/short-label.js';
import { measuredStyle } from './reader-type.js';
import { apply, copy, figureOf, put, words } from './page-render-catalog-read.js';
import { add, draw, line, MAX_DEPTH, nested, part } from './catalog-tree.js';

/** @typedef {import('./catalog-tree.js').Data} Data */
/** @typedef {import('./catalog-tree.js').Ctx} Ctx */
/** @typedef {import('./catalog-tree.js').Part} Part */

const INK = 'color: var(--ui-foreground); background-color: var(--ui-background); overflow-wrap: anywhere;';
const COLUMNS = ' display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); '
  + 'gap: var(--agility-gap-s, 0.5rem);';
const CARD = ' border: 1px solid var(--ui-input); padding: var(--agility-gap-s, 0.5rem);';
const TABLE = ' width: 100%; table-layout: fixed; border-collapse: collapse;';
const CELL = 'text-align: start; padding: 0.25em; border-block-end: 1px solid var(--ui-input);';

/** @param {unknown} type */
export const structuredType = type => type === 'card' || type === 'cards' || type === 'columns'
  || type === 'media' || type === 'table';

/** @param {Part} root @param {string} label */
function named(root, label) {
  if (!root.children.length) return;
  put(root.attrs, root.attrs.length, ['aria-label', shortLabel(label)]);
  return root;
}

/** Slots may hold one value or a list of blocks. @param {unknown} value @param {Ctx} c */
function many(value, c) {
  const own = c.read(value);
  return own.kind === 2 ? own.items : [value];
}

const keysOf = Object.keys, create = Object.create;
const SavedMap = Map, get = Map.prototype.get, set = Map.prototype.set, has = Map.prototype.has;

/** Project the entire subtree before a writer or a label can flatten any of its words. The root
 * already went through the outer renderer. Preserve table positions, shared values and stored input.
 * @param {Data} data @param {Ctx} c */
function projected(data, c) {
  const seen = new SavedMap();
  /** @param {unknown} value @param {string} slot @param {number} depth @returns {unknown} */
  function visit(value, slot, depth) {
    if (!value || typeof value !== 'object') return value;
    // A block can sit behind slots, a wrapper and a list at each level. Bound malformed containers too.
    if (depth > 4 * MAX_DEPTH) return;
    if (apply(has, seen, [value])) return apply(get, seen, [value]);
    // Omit cycles and remember omissions. Never expose a partially projected parent to its children.
    apply(set, seen, [value, undefined]);
    const own = c.read(value);
    if (own.kind === 2) {
      const list = [];
      for (let i = 0; i < own.items.length; i++) put(list, i, visit(own.items[i], slot, depth + 1));
      apply(set, seen, [value, list]);
      return list;
    }
    if (own.kind !== 1) return;
    // liveReaderBlock also checks emptiness. An empty stored run can gain words from its fallback,
    // and a populated one can disappear, so decide on the parent only after projecting its children.
    const block = create(null), keys = keysOf(own.data);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key !== 'binding') put(block, key, visit(own.data[key], key, depth + 1));
    }
    // An omitted action must not uncover an older one in slots.
    if (own.data.action != null && block.action == null) put(block, 'action', []);
    let output = block;
    if (depth && (block.type || own.data.binding)) {
      if (!block.type) put(block, 'type', slot === 'title' ? 'heading' : slot === 'media' ? 'figure'
        : slot === 'action' ? 'action' : 'paragraph');
      if (own.data.binding) put(block, 'binding', own.data.binding);
      const shown = liveReaderBlock(block, undefined);
      if (!shown) return;
      if (own.data.binding) {
        output = copy(c.read(shown).data);
        delete output.binding;
      }
    }
    apply(set, seen, [value, output]);
    return output;
  }
  return /** @type {Data} */ (visit(data, '', 0));
}

/** @param {Part} root @param {unknown} value @param {Ctx} c */
function pictures(root, value, c) {
  const list = many(value, c);
  let label = '';
  for (let i = 0; i < list.length; i++) {
    const item = list[i], data = c.read(item).data;
    const child = c.read(data.child).data, content = c.read(data.content).data;
    const alt = data.alt ?? child.alt ?? content.alt;
    const caption = words(data.caption ?? child.caption ?? content.caption);
    const figure = figureOf(typeof item === 'string' ? item : data, c.read);
    if (figure) {
      put(figure, 'alt', alt);
      if (caption) put(figure, 'caption', caption);
    }
    const picture = figure && draw(c, figure, `media.${i}`);
    if (picture) add(root, picture);
    else if (caption) add(root, line('p', caption));
    label ||= words(alt) || caption;
  }
  return label;
}

/** Adjacent text runs share a line. Each intervening block keeps its own place and renderer.
 * Only a visible item may name the card. Never flatten the stored list into a description.
 * @param {Part} root @param {unknown} value @param {Ctx} c @param {boolean} [title] */
function cardLines(root, value, c, title = false) {
  const wrapper = c.read(value).data;
  const list = many(!wrapper.type ? wrapper.blocks ?? wrapper.children ?? value : value, c);
  /** @type {unknown[]} */ let runs = [];
  let label = '';
  function flush() {
    const text = words(runs);
    if (text) add(root, line('p', text, '', title ? 'strong' : ''));
    label ||= text;
    runs = [];
  }
  for (let i = 0; i < list.length; i++) {
    const item = list[i], own = c.read(item), shown = own.data;
    if (item == null) continue;
    if (title || !shown.type || shown.type === 'text') {
      put(runs, runs.length, own.kind === 1 ? shown : item);
      continue;
    }
    flush();
    const child = draw(c, copy(shown), `body.${i}`);
    if (!child) continue;
    add(root, child);
    label ||= words(shown) || words(shown.alt);
  }
  flush();
  return label;
}

/** @param {Data} data @param {Ctx} c */
function card(data, c) {
  const slots = c.read(data.slots).data;
  const root = part('article', [['style', INK + CARD]]);
  const title = cardLines(root, data.title ?? slots.title, c, true);
  const body = cardLines(root, data.body ?? slots.body, c);
  const alt = pictures(root, data.media ?? slots.media, c);
  return finishCard(root, title || body || alt, data.action ?? slots.action, c);
}

/** @param {Part} root @param {string} name @param {unknown} value @param {Ctx} c */
function finishCard(root, name, value, c) {
  const actions = many(value, c);
  for (let i = 0; i < actions.length; i++) {
    const item = actions[i], action = c.read(item).data;
    if (action.hidden === true) continue;
    const href = safeActionUrl(action.href);
    const label = words(action.text) || words(action.label) || words(typeof item === 'string' ? item : action);
    if (!label) continue;
    name ||= label;
    if (href) {
      const style = measuredStyle(label, 'color: inherit; text-decoration: underline;', 'inline');
      add(root, part('a', [['href', href], ['style', style]], label));
    } else add(root, line('p', label));
  }
  return named(root, name || 'Card');
}

/** Keep the same title and body as the collection's prose, with each action on its own card.
 * @param {Data} data @param {Ctx} c */
function cards(data, c) {
  const root = part('div'), items = c.read(data.items).items;
  for (let i = -1; i < items.length; i++) {
    const item = i < 0 ? data : c.read(items[i]).data;
    if (item.hidden === true) continue;
    const fields = cardFields(item, i < 0);
    const shown = c.read(projected({ item: fields }, c).item).data;
    const lines = cardWords({ type: 'cards', slots: shown });
    const box = part('article', [['style', INK + CARD]]);
    for (let j = 0; j < lines.length; j++) add(box, line('p', lines[j]));
    const tile = finishCard(box, lines.length ? lines[0] : '', shown.action, c);
    if (tile) add(root, tile);
  }
  return root.children.length ? root : undefined;
}

/** @param {Data} data @param {Ctx} c */
function columns(data, c) {
  const root = part('div', [['role', 'group'], ['style', INK + COLUMNS]]);
  const list = c.read(data.columns).items;
  let label = words(data.title);
  for (let i = 0; i < list.length; i++) {
    const col = c.read(list[i]), box = part('div');
    const blocks = col.kind === 2 ? list[i] : col.data.blocks ?? col.data.children;
    nested(box, { blocks }, c, i);
    if (!box.children.length) continue;
    add(root, box);
    const items = c.read(blocks).items;
    for (let j = 0; !label && j < items.length; j++) label = words(items[j]);
  }
  return named(root, label || 'Columns');
}

/** @param {unknown} value @param {Ctx} c */
function cellText(value, c) {
  const data = c.read(value).data, raw = data.value ?? value;
  // A projected block can still carry its stale value. Plain scalar cells retain their original precedence.
  const projected = data.text ?? data.content;
  if (data.type && projected != null) return words(projected) || words(data.label);
  if (typeof raw === 'number' || typeof raw === 'boolean') return '' + raw;
  return words(data.label) || words(raw);
}

/** @param {unknown} row @param {Ctx} c */
function cells(row, c) {
  const own = c.read(row);
  return own.kind === 2 ? own.items : c.read(own.data.cells).items;
}

/** @param {Data} data @param {Ctx} c */
function table(data, c) {
  const rows = c.read(data.rows ?? c.read(data.content).data.rows).items;
  const root = part('table', [['style', INK + TABLE]]);
  const head = cells(data.head ?? data.header, c), labels = head.length ? head : cells(data.columns, c);
  const first = !labels.length && (data.header === true || data.head === true);
  const body = part('tbody');
  let name = words(data.title) || words(data.caption);
  // Keep blank cells in place so later values still belong to the right headers.
  for (let i = labels.length ? -1 : 0; i < rows.length; i++) {
    const list = i < 0 ? labels : cells(rows[i], c);
    if (!list.length) continue;
    const heading = i < 0 || (first && i === 0);
    const tr = add(heading ? add(root, part('thead')) : body, part('tr'));
    for (let j = 0; j < list.length; j++) {
      const header = i < 0 && !head.length ? cellText(c.read(list[j]).data.header, c) : '';
      const text = header || cellText(list[j], c);
      const scope = heading ? 'col' : j === 0 && data.headCol === true ? 'row' : '';
      const cell = add(tr, line(scope ? 'th' : 'td', text, CELL));
      if (scope) put(cell.attrs, cell.attrs.length, ['scope', scope]);
      name ||= text;
    }
  }
  if (body.children.length) add(root, body);
  return named(root, name || 'Table');
}

/** @param {Data} data @param {Ctx} c */
function content(data, c) {
  switch (data.type) {
    case 'card': return card(data, c);
    case 'columns': return columns(data, c);
    case 'media': {
      const root = part('div', [['role', 'group'], ['style', INK]]);
      return named(root, pictures(root, data, c) || 'Media');
    }
    case 'table': return table(data, c);
  }
}

/** Retain plain labels on legacy blocks that have no structured children.
 * @param {Data} stored @param {Ctx} c */
export function structuredParts(stored, c) {
  if (stored.type === 'cards') return cards(stored, c);
  if (stored.type === 'card' && hasText(stored.title)) {
    return card(projected(cardFields(stored, true), c), c);
  }
  const data = projected(stored, c);
  const tree = content(data, c);
  if (tree) return tree;
  const label = words(data.label) || words(data.title) || words(data.name);
  return label ? line('p', label) : undefined;
}
