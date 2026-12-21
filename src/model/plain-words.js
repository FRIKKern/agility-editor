// Which words each block type has, in the order PortableDoc's own HTML shows them, for a surface that does not draw
// the type itself (plain-block.js). A type this file has never heard of is read by the usual names for words. Ids,
// file addresses, stored JSON, enum keys and field names are never words.
import { isList } from './own-data.js';
import { isWeb, joined, listed, listItems, matches, names, newOut, push, recordOf, rowsOf, trimmed, Walk }
  from './plain-read.js';

/** @typedef {import('./plain-read.js').Data} Data */
/** @typedef {import('./plain-read.js').Read} Read */

const parse = JSON.parse, isWhole = Number.isSafeInteger;
/** The types that are all words, so their plain lines leave nothing out. */
const PROSE = names(['paragraph', 'heading', 'ingress', 'eyebrow', 'pullquote', 'rich-text', 'text', 'body', 'quote',
  'blockquote', 'note', 'notes', 'footnote', 'callout', 'byline', 'card', 'cards', 'action', 'link', 'button', 'list',
  'code', 'code-tabs', 'section', 'columns', 'tabs', 'expandable', 'steps', 'toc', 'figure', 'image', 'filetree',
  'terminal', 'divider', 'custom']);

/** @param {Data} d */
const own = (d) => d.text ?? d.content ?? d.value ?? d.heading;
/** @param {Data} d */
const inside = (d) => d.blocks ?? d.children ?? d.content;
/** @param {Data} d */
const slotsOf = (d) => recordOf(d.slots) ?? { __proto__: null };

/** @type {Read} */
const prose = (d, w) => w.many(own(d));
/** @type {Read} */
function quote(d, w) {
  prose(d, w);
  w.line(d.cite ?? d.attribution, '— ');
}
/** @type {Read} */
const note = (d, w) => w.join([d.label, w.text([d.lead, own(d)], ' – ')], ': ');
/** PortableDoc keeps a callout's later blocks in `slots.body`. @type {Read} */
function callout(d, w) {
  const text = d.text ?? d.content, { body } = slotsOf(d);
  w.line(d.title);
  w.many(text);
  if (text == null || typeof body !== 'string') w.many(body);
}
/** @type {Read} */
function card(d, w) {
  const slots = slotsOf(d), media = d.media ?? slots.media;
  w.many(d.title ?? slots.title);
  w.many(d.text ?? d.body ?? d.content ?? slots.body);
  if (media) picture(recordOf(media) ?? { src: media }, w);
  w.many(d.action ?? slots.action);
}
/** @type {Read} */
const action = (d, w) => w.link(w.words(d.text ?? d.label), d.href);
/** A picture, film or embed: its words, and that there was more to see. @type {Read} */
function picture(d, w) {
  const child = recordOf(d.child) ?? { __proto__: null }, content = recordOf(d.content) ?? { __proto__: null };
  if (d.src ?? child.src ?? content.src ?? d.target ?? d.poster) w.out.lossy = true;
  const alt = w.words(d.alt ?? child.alt ?? content.alt);
  if (alt) w.line(`Image: ${alt}`);
  else if (child.type && child.type !== 'image' && child.type !== 'figure') w.block(d.child);
  w.line(d.title);
  w.line(d.caption ?? child.caption ?? content.caption);
}
/** @type {Read} */
function list(d, w) {
  const start = isWhole(d.start) ? d.start : 1, items = listItems(d.items);
  for (let i = 0; i < items.length; i++) {
    const r = recordOf(items[i]);
    w.line(r ? r.text ?? r.content ?? r.value ?? r.label : items[i], d.ordered === true ? `${i + start}. ` : '• ');
    if (r && isList(r.items)) w.block({ type: 'list', items: r.items, ordered: r.ordered });
  }
}
/** @param {unknown} row @param {Walk} w */
function rowLine(row, w) {
  const cells = listItems(isList(row) ? row : recordOf(row)?.cells);
  let text = '', words = false;
  for (let i = 0; i < cells.length; i++) {
    const r = recordOf(cells[i]), cell = w.words(r?.header ?? cells[i]);
    text += (i ? ' | ' : '') + cell;
    words ||= cell !== '';
  }
  if (words) w.line(text);
}
/** @type {Read} */
function table(d, w) {
  w.line(d.title ?? d.caption);
  rowLine(isList(d.head) ? d.head : isList(d.header) ? d.header : d.columns, w);
  const rows = listItems(d.rows ?? recordOf(d.content)?.rows);
  for (let i = 0; i < rows.length; i++) rowLine(rows[i], w);
}
/** @type {Read} */
function stat(d, w) {
  w.join([w.text([d.value, d.denom], ' / '), d.unit], ' ');
  w.line(d.label);
  w.many(d.body);
  w.source(d.source);
}
const REFERENCE = /^\w+:[\w-]+$/;
/** @type {Read} */
function stage(d, w) {
  const text = w.text([d.title, d.detail], ', '), from = d.source;
  // `queue.ex:42` says where to look; `task:abc` is an internal reference.
  const at = typeof from === 'string' && text && !isWeb(from) && !matches(REFERENCE, from) ? ` (${from})` : '';
  w.join([d.kind, text + at], ': ');
  w.source(from);
}
/** @type {Read} */
function duel(d, w) {
  w.line(d.title);
  w.each(d.rows, (row) => {
    const delta = w.words(row.delta), label = w.words(row.label);
    const sides = [w.text([d.legendA, row.valueA], ' '), w.text([d.legendB, row.valueB], ' ')];
    w.join([delta ? `${label} (${delta})` : label, joined(sides, ', ')], ': ');
  });
  w.source(d.source);
}
/** @type {Read} */
function chart(d, w) {
  w.line(d.title);
  w.line(d.caption);
  const at = listItems(recordOf(d.axes)?.xLabels);
  w.each(d.series, (row) => {
    const points = listItems(row.points);
    /** @type {string[]} */ const said = [];
    for (let i = 0; i < points.length; i++) {
      push(said, w.text([i < at.length ? at[i] : '', recordOf(points[i])?.y ?? points[i]], ' '));
    }
    w.join([row.label, joined(said, ', ')], ': ');
  });
}
const GIT = /^(?:diff --git |index [\da-f]+\.\.|--- |\+\+\+ )/;
/** The changed lines without git's own header. @type {Read} */
function diff(d, w) {
  w.line(d.file);
  const rows = rowsOf(typeof d.diff === 'string' ? d.diff : '');
  let text = '';
  for (let i = 0; i < rows.length; i++) if (!matches(GIT, rows[i])) text += (text ? '\n' : '') + rows[i];
  w.line(text);
}
/** @type {Read} */
function endpoint(d, w) {
  w.join([d.method, d.path], ' ');
  w.many(d.summary ?? d.description);
  w.each(d.params, (row) => w.join([row.name,
    w.text([row.in, row.type, row.required === true ? 'required' : '', row.description], ', ')], ': '));
}
/** @type {Read} */
function moment(d, w) {
  w.line(d.overline);
  w.line(d.title);
  w.join([d.value, d.unit], ' ');
  w.many(d.body);
  w.source(d.source);
}
/** A title, a list read row by row, and a caption. @param {string} key @param {Read} read @returns {Read} */
const rows = (key, read) => (d, w) => {
  w.line(d.title);
  w.each(d[key] ?? d.items, read);
  w.line(d.caption);
  w.source(d.source);
};
/** The fields named, in order, each a line or blocks. @param {string[]} keys @returns {Read} */
const parts = (keys) => (d, w) => {
  for (let i = 0; i < keys.length; i++) w.many(keys[i] === 'blocks' ? inside(d) : d[keys[i]]);
};
/** @type {Read} */
function columns(d, w) {
  const all = listItems(d.columns);
  for (let i = 0; i < all.length; i++) {
    const column = recordOf(all[i]);
    w.many(column ? inside(column) : all[i]);
  }
}

const NAMES = ['overline', 'kicker', 'eyebrow', 'label', 'title', 'heading', 'headline', 'name', 'subtitle',
  'subheading', 'lead', 'summary', 'intro', 'question', 'prompt', 'quote', 'text', 'content', 'value', 'unit', 'body',
  'description', 'detail', 'message', 'answer', 'items', 'rows', 'cells', 'columns', 'nodes', 'steps', 'tabs', 'notes',
  'entries', 'sections', 'slots', 'blocks', 'children', 'child', 'caption', 'note', 'legend', 'footer', 'cite',
  'attribution', 'author'];
const ID = /^(?:[\da-f]{8}-[\da-f-]{27}|[\da-f]{20,}|[a-z][a-z\d+.-]*:\/\/.*|data:.*)$/i;

/** An address, an id, an enum key or stored JSON is no words, whatever its field is called. @param {string} raw */
function internal(raw) {
  const text = trimmed(raw);
  if (!matches(/\s/, text) && (matches(/_/, text) || matches(ID, text))) return true;
  if (text[0] !== '{' && text[0] !== '[') return false;
  try { return typeof parse(text) === 'object'; } catch { return false; }
}
/** @type {Read} */
function other(d, w) {
  for (let i = 0; i < NAMES.length; i++) {
    const value = d[NAMES[i]];
    if (typeof value === 'string' && internal(value)) w.out.lossy = true;
    else w.many(value);
  }
}

/** @type {Readonly<Record<string, Read>>} */
const READ = Object.freeze(Object.assign(Object.create(null), {
  paragraph: prose, heading: prose, ingress: prose, eyebrow: prose, pullquote: prose, 'rich-text': prose, text: prose,
  body: prose, quote, blockquote: quote, note, notes: rows('items', note), footnote: rows('notes', prose), callout,
  byline: (d, w) => w.join(isList(d.items) ? listItems(d.items) : [own(d)], ' · '),
  card, cards: rows('items', card), action, link: action, button: action, list, table, columns, custom: other,
  divider() {}, image: picture, figure: picture, video: picture, media: picture, asciicast: picture, embed: picture,
  audio: picture, gallery: rows('items', picture), section: parts(['title', 'blocks']),
  terminal: parts(['title', 'blocks', 'footer']),
  toc: rows('items', (d, w) => w.line(own(d) ?? d.title ?? d.label)), tabs: rows('tabs', parts(['label', 'blocks'])),
  expandable: parts(['summary', 'blocks']), steps: rows('steps', parts(['title', 'text', 'blocks'])),
  form: rows('questions', (d, w) => w.line(d.prompt ?? d.label ?? d.title)), heatmap: parts(['title', 'caption']),
  stat, stats: rows('items', stat), 'stat-grid': rows('items', stat), stage, pipeline: rows('nodes', stage), duel,
  chart, diff, 'api-endpoint': endpoint, lineage: rows('nodes', moment),
  'bar-chart': rows('bars', (d, w) => w.join([d.label, d.value], ': ')),
  'gauge-list': rows('rows', (d, w) => w.join([d.label, w.text([d.value, d.note], ', ')], ': ')),
  code: (d, w) => w.line(d.code ?? d.value ?? own(d)), equation: (d, w) => w.line(d.tex ?? own(d)),
  'code-tabs': rows('tabs', (d, w) => { w.line(d.label); w.line(d.code ?? d.value ?? own(d)); }),
  diagram: (d, w) => { w.line(d.title); w.line(d.source ?? d.code ?? own(d)); w.line(d.caption); },
  filetree: (d, w) => { w.line(d.title); w.line(own(d)); w.line(d.legend); },
}));

/** Whether the type's own words are listed here. @param {unknown} type */
export const isKnown = (type) => typeof type === 'string' && READ[type] !== undefined;
/** @param {unknown} type */
export const isProse = (type) => listed(PROSE, type);

/** The block's words as lines of runs, in reading order. Never throws. @param {unknown} block */
export function plainLines(block) {
  const out = newOut();
  new Walk({ read: READ, prose: PROSE, other }, out).block(block);
  return out;
}
