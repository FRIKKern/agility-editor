// Structured alternatives to plain prose. Both writers consume these nodes, including native figures
// and the same depth-limited nested blocks used by galleries and steps.
import { liveReaderBlock } from '../model/reader-words.js';
import { safeActionUrl } from '../model/page-url.js';
import { shortLabel } from '../model/short-label.js';
import { copy, figureOf, put, words } from './page-render-catalog-read.js';
import { add, draw, line, nested, part } from './catalog-tree.js';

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
export const structuredType = type => type === 'card' || type === 'columns' || type === 'media' || type === 'table';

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

// A slot may be an untyped value or a bound block. Apply the reader's omission and fallback
// rules before extracting its label or destination. Nested blocks also pass through draw as usual.
/** @param {Data} data @param {string} type @param {Ctx} c */
function projected(data, type, c) {
  if (!data.binding) return data;
  const block = copy(data);
  if (!block.type) put(block, 'type', type);
  const shown = liveReaderBlock(/** @type {import('../model/types.js').Block} */ (block), undefined);
  return shown && c.read(shown).data;
}

/** @param {Part} root @param {unknown} value @param {Ctx} c */
function pictures(root, value, c) {
  const list = many(value, c);
  let label = '';
  for (let i = 0; i < list.length; i++) {
    const item = list[i], data = projected(c.read(item).data, 'figure', c);
    if (!data) continue;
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
  const list = many(value, c);
  /** @type {unknown[]} */ let runs = [];
  let label = '';
  function flush() {
    const text = words(runs);
    if (text) add(root, line('p', text, '', title ? 'strong' : ''));
    label ||= text;
    runs = [];
  }
  for (let i = 0; i < list.length; i++) {
    const item = list[i], own = c.read(item);
    const shown = projected(own.data, title ? 'heading' : 'paragraph', c);
    if (!shown) continue;
    if (title || !shown.type || shown.type === 'text') {
      put(runs, runs.length, own.kind === 1 ? shown : item);
      continue;
    }
    flush();
    const child = draw(c, copy(own.data), `body.${i}`);
    if (!child) continue;
    add(root, child);
    label ||= words(shown.heading) || words(shown.text) || words(shown.content) || words(shown.alt);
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
  const actions = many(data.action ?? slots.action, c);
  let name = title || body || alt;
  for (let i = 0; i < actions.length; i++) {
    const item = actions[i], action = projected(c.read(item).data, 'action', c);
    if (!action) continue;
    const href = safeActionUrl(action.href);
    const label = words(action.text) || words(action.label) || words(typeof item === 'string' ? item : action);
    if (!label) continue;
    name ||= label;
    if (href) add(root, part('a', [['href', href], ['style', 'color: inherit; text-decoration: underline;']], label));
    else add(root, line('p', label));
  }
  return named(root, name || 'Card');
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
    const first = c.read(c.read(blocks).items[0]).data;
    if (!first.binding) label ||= words(first);
  }
  return named(root, label || 'Columns');
}

/** @param {unknown} value @param {Ctx} c */
function cellText(value, c) {
  const data = c.read(value).data, raw = data.value ?? value;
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
      const text = cellText(list[j], c);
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
 * @param {Data} data @param {Ctx} c */
export function structuredParts(data, c) {
  const tree = content(data, c);
  if (tree) return tree;
  const label = words(data.label) || words(data.title) || words(data.name);
  return label ? line('p', label) : undefined;
}
