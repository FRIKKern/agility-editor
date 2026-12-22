// What each block type holds, in one table: the fields that are content, shown to readers word for word on every
// surface, and the ones that are settings, never shown as words. A type or a field that is not here is unknown: the
// author sees it, readers don't (reader-parts.js). The field decides, never what its text looks like.
//
// From the type contracts (type-contracts.js), PortableDoc's block schema with its other names for a type, the fields
// this editor's own forms and pictures write, and the readers in plain-words.js. How to read a line: `title` is
// content; `level~` is a setting; `source^` is content, less a value that is only an internal reference;
// `title?` is a name some surfaces say in place of words the block doesn't have, or draw where they have room for it;
// `rows[label value]` is a record, or a list of them, with fields of its own.
import { matches, names, trimmed } from './plain-tools.js';

/** A type's fields: `words`, `setting`, `source`, `name`, or the fields of the records inside.
 * @typedef {'words' | 'setting' | 'source' | 'name' | Shape} Kind */
/** @typedef {{ readonly [field: string]: Kind }} Shape */

/** On any block: PortableDoc's own keys, a store's keys, and the mail settings this editor writes. */
const ANY = 'id~ _id~ key~ _key~ type~ _type~ bleed~ locked~ role~ intent~ readOnly~ interactive~ '
  + 'binding[field~ mode~ fallback?] attrs[href~ start~ level~] anchor~ level~ tone~ align~ editable~ bindable~ ';
/** The names drafts gave a block, said in place of words it doesn't have. */
const NAMED = 'heading? label? title? name? ';
const PROSE = `text content ${NAMED} `;
const SOURCE = 'src~ width~ height~ fit~ crop~ focal~ aspect~ decorative~ poster~ loop~ captions~ target~ url~ ';
const MEDIA = `alt? caption? ${SOURCE}`;
const PICTURE = `alt caption text? ${NAMED} content[${MEDIA}] child[${MEDIA}] ${SOURCE} `;
const LINK = 'label text? title? name? href~ url~ priority~ size~ style~ variant~ disabled~ ';
const SHOWN = `media[${PICTURE}] action[${LINK}] `;
const SLOTS = `slots[title body ${SHOWN}] `;
const CARD = `${NAMED} title text body content ${SHOWN} ${SLOTS} span~ `;
const LIST = `${NAMED} items[text content children checked~] ordered~ start~ task~ text? content? `;
const BLOCKS = 'blocks children ';
const STAT = 'value denom unit label body source^ max~ dots~ spark~ verdict~ ';
const STAGE = 'kind title detail source ';
const CELLS = 'cells text content value label header? ';

/** @type {Record<string, string>} */
const TABLE = {
  'paragraph rich-text text body custom field-bound ingress eyebrow pullquote': PROSE,
  heading: `${PROSE} heading`,
  hero: `heading text content ${SLOTS} title? body? ${SHOWN}`,
  // PortableDoc's `cite` has no place on a quote as this editor draws it, so the author is told.
  quote: `${PROSE} attribution`,
  blockquote: `${PROSE} attribution cite`,
  callout: `${PROSE} title slots[body] collapsed~ collapsible~`,
  note: `label lead text content slots[label lead body]`,
  notes: 'title items[label lead text content] caption',
  footnote: 'title notes[text content] caption',
  byline: 'items text content',
  'action button link': LINK,
  card: CARD,
  cards: `${NAMED} items[title text body content heading? ${SHOWN} ${SLOTS} span~] ${SLOTS} text? content?`,
  'list bulletList bullet_list bulleted-list bulleted_list bullet-list numbered_list ordered-list orderedList': LIST,
  'doc list-item listItem': `${BLOCKS} content text? checked~`,
  'row cell table-row table-cell tableRow tableCell': 'cells? text? content? value? label? header?',
  divider: '',
  'image figure media': PICTURE,
  'video audio asciicast': `title alt caption ${SOURCE}`,
  embed: `${NAMED} title caption ${SOURCE}`,
  gallery: `${NAMED} items[${PICTURE}] caption layout~`,
  code: `${NAMED} code text content value lang~ language~ emphasis~`,
  'code-tabs': 'title tabs[label code text content value lang~ language~] caption syncKey~',
  equation: 'tex text content display~',
  diagram: 'title source code text content caption kind~',
  diff: 'file diff lang~',
  filetree: 'title text content value legend',
  section: `title ${BLOCKS} heading? layout~ variant~`,
  columns: `${NAMED} columns[${BLOCKS} width~ span~]`,
  tabs: `${NAMED} tabs[label ${BLOCKS} title?]`,
  expandable: `${NAMED} summary ${BLOCKS} open~`,
  steps: `${NAMED} steps[title text content ${BLOCKS}]`,
  terminal: `title ${BLOCKS} footer live~`,
  toc: `${NAMED} items[text content title label] depth~ numbered~ sticky~`,
  table: `${NAMED} head[${CELLS}] header[${CELLS}] columns[${CELLS} width~] rows[${CELLS}] content[rows[${CELLS}]]`
    + ' caption? cols~ headCol~ spans~',
  form: 'title intro text description questions[prompt label question value placeholder options[label value id~]'
    + ' kind~ required~ name~] submit[label? href~] href~ kind~',
  stat: STAT,
  'stats stat-grid': `title items[${STAT}] caption sourceDefault^`,
  stage: STAGE,
  pipeline: `title nodes[${STAGE}] caption`,
  duel: 'title legendA legendB rows[label delta valueA valueB source^] source^ sourceDefault^',
  lineage: 'title nodes[overline title value unit body source^] caption source^ sourceDefault^',
  'bar-chart': 'title bars[label value] caption source^ values~',
  'gauge-list': 'title rows[label value note max~] caption source^ max~',
  chart: 'title caption axes[xLabels] series[label points[y x~]] kind~',
  heatmap: 'title caption cells~',
  'api-endpoint': 'method path summary description params[name in type required~ description]',
};

/** A run, a link or another part of a line, and a record that names no type. */
const INLINE = `${ANY} text value content children inline runs label blocks href~ url~ rel~ target~ marks[${ANY}`
  + ' type href~ rel~ target~] ';

/** @param {string} spec @returns {Shape} */
function shapeOf(spec) {
  /** @type {any[]} */ const open = [Object.create(null)];
  for (const [, name, mark] of spec.matchAll(/([\w-]+)([~^?[]?)|\]/g)) {
    const shape = open[open.length - 1];
    if (!name) open.pop();
    else if (mark === '[') open.push(shape[name] = Object.create(null));
    else shape[name] = mark === '~' ? 'setting' : mark === '^' ? 'source' : mark === '?' ? 'name' : 'words';
  }
  return open[0];
}

/** @type {Record<string, Shape>} */ const SHAPES = Object.create(null);
for (const [types, spec] of Object.entries(TABLE)) {
  const shape = shapeOf(ANY + spec);
  for (const type of types.split(' ')) SHAPES[type] = shape;
}
/** PortableDoc's other names for a heading. */
for (const type of ['h1', 'h2', 'h3']) SHAPES[type] = SHAPES.heading;
/** A run and a line of plain text share a name. As a part of a line it is read as a run. */
export const INLINE_FIELDS = shapeOf(INLINE);

/** The types with a line in the table. */
export const KNOWN_TYPES = Object.freeze(Object.keys(SHAPES));
/** A known type's fields, or undefined. @param {unknown} type @returns {Shape | undefined} */
export const fieldsOfType = (type) => typeof type === 'string' ? SHAPES[type] : undefined;
/** Whether the type is one this editor knows. @param {unknown} type */
export const isKnown = (type) => fieldsOfType(type) !== undefined;

const ORDERED = names(['numbered_list', 'ordered-list', 'orderedList']);
const LISTS = names(['bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'bullet-list']);
const TITLES = names(['h1', 'h2', 'h3']);
/** The name this editor has for a type PortableDoc spells in more ways. @param {string} type */
export const plainType = (type) => ORDERED[type] || LISTS[type] ? 'list' : TITLES[type] ? 'heading' : type;
/** @param {unknown} type */
export const isOrdered = (type) => typeof type === 'string' && ORDERED[type] === true;

const REFERENCE = /^(?:commit|task|paper):\S+$/i;
/** Whether a source is nothing but a reference to something inside the house. The one place where a value decides,
 * and only for the fields marked `^` above. @param {unknown} source */
export const isReference = (source) => typeof source === 'string' && matches(REFERENCE, trimmed(source));
