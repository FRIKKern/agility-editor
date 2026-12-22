// The types this editor knows, and which fields hold content in the older ones: the types no surface of this editor
// draws itself, and Agility's own where Email or Terminal says them as words. Those are read by this list alone
// (plain-words.js): a field that is not here is not shown. The names are PortableDoc's (spec/blocks.schema.json and
// its text writer) and, for Agility's own types, the ones their contracts and Web use. `rows[label value]` is a
// record, or a list of them. The few settings a reader needs (an address, a list's start) are listed with the rest.
import { isInline, listItems, matches, names, push, recordOf, trimmed } from './plain-tools.js';
import { isList } from './own-data.js';

/** @typedef {import('./plain-tools.js').Data} Data */
/** A field's own fields, or true for content. @typedef {{ readonly [field: string]: true | Shape }} Shape */

const BLOCKS = 'blocks children', PICTURE = 'src alt caption content child';
const STAT = 'value denom unit label body source', STAGE = 'kind title detail source';
const CELL = 'text content value label header';
const SLOTS = 'slots[title body media action]', CARD = `title text body content media action ${SLOTS}`;

/** The types only PortableDoc draws. @type {Record<string, string>} */
const OLDER = {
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
/** Agility's own types, and PortableDoc's other names for them. @type {Record<string, string>} */
const OWN = {
  'paragraph rich-text text body custom field-bound eyebrow pullquote': 'text content',
  'heading h1 h2 h3': 'heading text content', quote: 'text content attribution cite',
  callout: 'title text content slots[body]', 'action button': 'label text href', link: 'label text title children href',
  divider: '',
  card: CARD, hero: `heading ${CARD}`, cards: `items[${CARD}] ${SLOTS}`,
  'list bulletList bullet_list bulleted-list bulleted_list bullet-list numbered_list ordered-list orderedList':
    'items[text content children] ordered start',
  'doc list-item listItem': `${BLOCKS} content text`, 'image figure media': PICTURE,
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

/** @param {unknown} type */
export const isKnown = (type) => typeof type === 'string' && (OLDER_SHAPES[type] ?? OWN_SHAPES[type]) !== undefined;
/** Whether a value is a block, or a part of a line, of a type nobody knows: it has no words for a reader. A row of a
 * known type is not a block, whatever its own `type` says, so a caller does not ask about one.
 * @param {unknown} type */
export const isUnknownType = (type) => typeof type === 'string' && trimmed(type) !== '' && !isKnown(type)
  && !isInline(type);
/** The same of a value. @param {unknown} value */
export const isUnknown = (value) => isUnknownType(recordOf(value)?.type);
/** What a reader gets in place of a block of such a type. */
export const UNKNOWN = 'This part of the page can’t be shown here.';

/** Only the fields a shape names. A list in a list of rows holds blocks (a column) or cells, not rows.
 * @param {unknown} value @param {Shape} shape @param {number} [lists] @returns {any} */
function picked(value, shape, lists = 0) {
  if (isList(value)) {
    if (lists && shape.blocks) return value;
    /** @type {unknown[]} */ const out = [], items = listItems(value);
    for (let i = 0; i < items.length; i++) push(out, picked(items[i], shape, lists + 1));
    return out;
  }
  const d = recordOf(value);
  if (lists > 1 && isUnknown(d)) return { type: d.type };
  // A run in the place of a row of text, as in a table's cell, is a line of its own.
  if (!d || (shape.text && isInline(d.type))) return value;
  /** @type {Data} */ const out = {};
  for (const name in shape) {
    const inner = shape[name];
    if (d[name] !== undefined) out[name] = inner === true ? d[name] : picked(d[name], inner);
  }
  return out;
}

const NAMES = ['heading', 'label', 'title', 'name', 'text'];
/** A block's content alone. An older type also keeps the one name Web has always shown for it, as `name`.
 * @param {Data} d @returns {{ block: Data, name?: string }} */
export function contentOf(d) {
  const older = OLDER_SHAPES[d.type], block = { type: d.type, ...picked(d, older ?? OWN_SHAPES[d.type]) };
  for (let i = 0; older && i < NAMES.length; i++) {
    const words = d[NAMES[i]];
    if (typeof words === 'string' && trimmed(words)) return { block, ...(!older[NAMES[i]] && { name: words }) };
  }
  return { block };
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
