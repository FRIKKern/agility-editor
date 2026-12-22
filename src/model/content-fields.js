// The types this editor knows, and which fields hold content in the older ones: the types Web doesn't draw itself, and
// Agility's own where they stand too deep in one of those to be drawn. Those are read by this list alone
// (plain-words.js): a field that is not here is not shown. The names are PortableDoc's (spec/blocks.schema.json and
// its text writer) and, for Agility's own types, the ones their contracts and Web use. `rows[label value]` is a
// record, or a list of them. The few settings a reader needs (an address, a list's start) are listed with the rest.
import { isList } from './own-data.js';
import { isInline, itemAt, matches, names, push, recordOf, sizeOf, trimmed } from './plain-tools.js';

/** @typedef {import('./plain-tools.js').Data} Data */
/** A field's own fields, or true for content. @typedef {{ readonly [field: string]: true | Shape }} Shape */

const call = Reflect.apply, construct = Reflect.construct, SavedSet = Set;
const { has: setHas, add: setAdd, delete: setDelete } = Set.prototype;
const BLOCKS = 'blocks children', PICTURE = 'src alt caption content child';
const STAT = 'value denom unit label body source', STAGE = 'kind title detail source';
const CELL = 'text content value label header';
const SLOTS = 'slots[title body media action]', CARD = `title text body content media action ${SLOTS}`;

/** The types Web doesn't draw itself: the ones only PortableDoc draws, and its other names for a type this editor has.
 * @type {Record<string, string>} */
const OLDER = {
  body: 'text content', 'h1 h2 h3': 'heading text content', 'doc list-item listItem': `${BLOCKS} content text`,
  'bulletList bullet_list bulleted-list bulleted_list bullet-list numbered_list ordered-list orderedList':
    'items[text content children] ordered start',
  ingress: 'text content', blockquote: 'text content attribution cite', byline: 'items text',
  note: 'label lead text content slots[label lead body]', notes: 'items[label lead text content]',
  footnote: 'notes[text]', section: `title ${BLOCKS}`, terminal: `title ${BLOCKS} footer`,
  'code-tabs': 'tabs[label value]', equation: 'tex', diagram: 'source caption', diff: 'file diff',
  filetree: 'text legend', 'api-endpoint': 'method path params[name in type required]', asciicast: 'caption src poster',
  video: 'src poster', audio: 'src', heatmap: '', stat: STAT, 'stats stat-grid': `items[${STAT}] sourceDefault`,
  stage: STAGE, pipeline: `nodes[${STAGE}]`, 'bar-chart': 'bars[label value]',
  'gauge-list': 'title rows[label value note]', chart: 'caption axes[xLabels] series[label points[y]]',
  duel: 'legendA legendB rows[label delta valueA valueB source] sourceDefault',
  lineage: 'nodes[overline title value unit body source] sourceDefault',
};
/** Agility's own types. @type {Record<string, string>} */
const OWN = {
  'paragraph rich-text text custom field-bound eyebrow pullquote': 'text content',
  heading: 'heading text content', quote: 'text content attribution cite',
  callout: 'title text content slots[body]', 'action button': 'label text href', link: 'label text title children href',
  divider: '',
  card: CARD, hero: `heading ${CARD}`, cards: `items[${CARD}] ${SLOTS}`,
  list: 'items[text content children] ordered start', 'image figure media': PICTURE,
  embed: 'target title caption', gallery: `items[${PICTURE}] caption`, code: 'code text content value',
  columns: `columns[${BLOCKS}]`, tabs: `tabs[label title ${BLOCKS}]`, expandable: `summary ${BLOCKS}`,
  steps: `steps[title text content ${BLOCKS}]`, toc: 'items[text content title label]',
  table: `head[${CELL}] header[${CELL}] columns[${CELL}] rows[${CELL} cells] content[rows[${CELL} cells]]`,
  form: 'title intro text description questions[prompt label question value placeholder options[label value]]'
    + ' submit[label]',
};

/** @param {string} spec @returns {Shape} */
function shapeOf(spec) {
  /** @type {any[]} */ const open = [Object.create(null)];
  for (const [, name, inner] of spec.matchAll(/([\w-]+)(\[)?|\]/g)) {
    const shape = open[open.length - 1];
    if (!name) open.pop();
    else if (inner) open.push(shape[name] = Object.create(null));
    else shape[name] = true;
  }
  return open[0];
}
/** @param {Record<string, string>} table @returns {Record<string, Shape>} */
function shapesOf(table) {
  const out = Object.create(null);
  for (const types of Object.keys(table)) for (const type of types.split(' ')) out[type] = shapeOf(table[types]);
  return out;
}
const OLDER_SHAPES = shapesOf(OLDER), OWN_SHAPES = shapesOf(OWN);
/** The older types, for the tests that go through each. */
export const OLDER_TYPES = Object.freeze(Object.keys(OLDER_SHAPES));

/** Whether the type is one Web doesn't draw itself. @param {unknown} type */
export const isOlder = (type) => typeof type === 'string' && OLDER_SHAPES[type] !== undefined;
/** @param {unknown} type */
export const isKnown = (type) => typeof type === 'string' && (OLDER_SHAPES[type] ?? OWN_SHAPES[type]) !== undefined;
/** Whether a value is a block, or a part of a line, of a type nobody knows: it has no words for a reader. A row of a
 * known type is not a block, whatever its own `type` says, so a caller does not ask about one.
 * @param {unknown} type */
export const isUnknownType = (type) => typeof type === 'string' && trimmed(type) !== '' && !isKnown(type)
  && !isInline(type);
/** The same of a value. @param {unknown} value */
export const isUnknown = (value) => isUnknownType(recordOf(value)?.type);
/** Whether a value is a block Web doesn't draw itself. @param {unknown} value */
export const isOther = (value) => isOlder(recordOf(value)?.type) || isUnknown(value);
/** What a reader gets in place of a block of such a type. */
export const UNKNOWN = 'This part of the page can’t be shown here.';

const MAX_DEPTH = 48;
/** What one block may cost, and the lists and records being read, so one that holds itself is read once.
 * @typedef {{ cut: boolean, left: number, open: Set<unknown> }} Cost */

/** Only the fields a shape names. A list in a list of rows holds blocks (a column) or cells, not rows. It stops where
 * the reader does (plain-read.js), and at a list that holds itself.
 * @param {Cost} cost @param {unknown} value @param {Shape} shape @param {number} depth @param {number} [lists]
 * @returns {any} */
function picked(cost, value, shape, depth, lists = 0) {
  if (value === null || typeof value !== 'object') return value;
  if (depth > MAX_DEPTH || cost.left-- <= 0 || call(setHas, cost.open, [value])) {
    cost.cut = true;
    return undefined;
  }
  if (isList(value) && lists && shape.blocks) return value;
  const d = recordOf(value);
  // A cell can be a block, where a row can't. A film is neither: it has no words.
  const cell = lists > 1 || (!!lists && !!shape.header && !shape.cells);
  if (d && depth && (d.type === 'video' || (cell && isOther(d)))) {
    const { block, left } = contentOf(d, cost.left);
    cost.left = left;
    return block;
  }
  // A run in the place of a row of text, as in a table's cell, is a line of its own.
  if (d && shape.text && isInline(d.type)) return value;
  call(setAdd, cost.open, [value]);
  /** @type {any} */ const out = d ? {} : [];
  for (let i = 0, size = d ? 0 : sizeOf(value); i < size && !cost.cut; i++) {
    if (cost.left-- <= 0) cost.cut = true;
    else push(out, picked(cost, itemAt(value, i), shape, depth + 1, lists + 1));
  }
  if (d) {
    for (const name in shape) {
      const inner = shape[name];
      if (name === 'slots' && isOther(d[name])) continue;
      if (d[name] !== undefined) out[name] = inner === true ? d[name] : picked(cost, d[name], inner, depth + 1);
    }
  }
  call(setDelete, cost.open, [value]);
  return out;
}

const WORDS = ['heading', 'text', 'content'], NAMES = ['label', 'title', 'name'];
/** The one field Web has always shown of a type it doesn't draw, whatever the type's definition says: its heading, its
 * text or its content when that is a string, also an empty one, and only else its label, title or name.
 * @param {Data} d */
function mainField(d) {
  for (let i = 0; i < WORDS.length; i++) if (typeof d[WORDS[i]] === 'string') return WORDS[i];
  for (let i = 0; i < NAMES.length; i++) {
    if (typeof d[NAMES[i]] === 'string' && trimmed(d[NAMES[i]])) return NAMES[i];
  }
}
/** A block's content alone. An older type also keeps the one field Web has always shown for it, as `name`; a film had
 * none. `cut`: some of it was past the limits, `left` what is left of them.
 * @param {Data} d @param {number} steps the most values to read
 * @returns {{ block: Data, name?: string, cut: boolean, left: number }} */
export function contentOf(d, steps) {
  const older = OLDER_SHAPES[d.type], cost = { cut: false, left: steps, open: construct(SavedSet, []) };
  const block = { type: d.type, ...picked(cost, d, older ?? OWN_SHAPES[d.type] ?? {}, 0) };
  const key = older && d.type !== 'video' ? mainField(d) : undefined;
  return { block, cut: cost.cut, left: cost.left, ...(key && !older[key] && trimmed(d[key]) && { name: d[key] }) };
}

/** A record; its content alone when it is a block Web doesn't draw. @param {unknown} value
 * @param {{ steps: number }} out what is left to spend */
export function contentIn(value, out) {
  const d = recordOf(value);
  if (!d || !isOther(d)) return d;
  const { block, left } = contentOf(d, out.steps);
  out.steps = left;
  return block;
}

const ORDERED = names(['numbered_list', 'ordered-list', 'orderedList']), TITLES = names(['h1', 'h2', 'h3']);
const LISTS = names(['bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'bullet-list']);
/** The name this editor has for a type PortableDoc spells in more ways. @param {string} type */
export const plainType = (type) => ORDERED[type] || LISTS[type] ? 'list' : TITLES[type] ? 'heading' : type;
/** @param {unknown} type */
export const isOrdered = (type) => typeof type === 'string' && ORDERED[type] === true;

/** The types whose `source` says where a figure is from. */
const SOURCED = names(['stat', 'stats', 'stat-grid', 'duel', 'lineage']);
const REFERENCE = /^(?:commit|task|paper):\S+$/i;
/** Whether a source is nothing but a reference to something inside the house. @param {unknown} source */
export const isReference = (source) => typeof source === 'string' && matches(REFERENCE, trimmed(source));
/** @param {unknown} type */
export const isSourced = (type) => typeof type === 'string' && SOURCED[type] === true;
