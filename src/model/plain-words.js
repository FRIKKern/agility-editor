// Which words each block type has, in the order PortableDoc's own HTML shows them, for a surface that does not draw
// the type itself (plain-block.js). A type this file has never heard of is read by the usual names for words, less
// each text that is an address, an id, a key or stored JSON (internal-text.js).
import { isReference } from './internal-text.js';
import { isList } from './own-data.js';
import { newOut, readItems, Walk } from './plain-read.js';
import { joined, listed, matches, names, push, recordOf, rowsOf } from './plain-tools.js';

/** @typedef {import('./plain-read.js').Data} Data */
/** @typedef {import('./plain-read.js').Read} Read */

const isWhole = Number.isSafeInteger;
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
const note = (d, w) => w.say(joined([w.words(d.label), w.text([d.lead, own(d)], ' – ')], ': '));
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
  const start = isWhole(d.start) ? d.start : 1;
  readItems(w.out, d.items, (item, i) => {
    const r = recordOf(item);
    w.line(r ? r.text ?? r.content ?? r.value ?? r.label : item, d.ordered === true ? `${i + start}. ` : '• ');
    if (r && isList(r.items)) w.block({ type: 'list', items: r.items, ordered: r.ordered });
  });
}
/** @param {unknown} row @param {Walk} w */
function rowLine(row, w) {
  let text = '', words = false;
  readItems(w.out, isList(row) ? row : recordOf(row)?.cells, (item, i) => {
    const r = recordOf(item), cell = w.words(r?.header ?? item);
    text += (i ? ' | ' : '') + cell;
    words ||= cell !== '';
  });
  if (words) w.say(text);
}
/** @type {Read} */
function table(d, w) {
  w.line(d.title ?? d.caption);
  rowLine(isList(d.head) ? d.head : isList(d.header) ? d.header : d.columns, w);
  readItems(w.out, d.rows ?? recordOf(d.content)?.rows, (row) => rowLine(row, w));
}
/** @type {Read} */
function stat(d, w) {
  w.say(joined([w.text([d.value, d.denom], ' / '), w.words(d.unit)], ' '));
  w.line(d.label);
  w.many(d.body);
  w.source(d.source);
}
/** @type {Read} */
function stage(d, w) {
  const text = w.text([d.title, d.detail], ', '), from = d.source;
  // `queue.ex:42` says where to look; `task:abc` is an internal reference.
  const at = typeof from === 'string' && text && !isReference(from) ? ` (${w.words(from)})` : '';
  w.say(joined([w.words(d.kind), text + at], ': '));
  w.source(from);
}
/** @type {Read} */
function duel(d, w) {
  w.line(d.title);
  w.each(d.rows, (row) => {
    const delta = w.words(row.delta), label = w.words(row.label);
    const sides = [w.text([d.legendA, row.valueA], ' '), w.text([d.legendB, row.valueB], ' ')];
    w.say(joined([delta ? `${label} (${delta})` : label, joined(sides, ', ')], ': '));
  });
  w.source(d.source);
}
/** @type {Read} */
function chart(d, w) {
  w.line(d.title);
  w.line(d.caption);
  /** @type {unknown[]} */ const at = [];
  readItems(w.out, recordOf(d.axes)?.xLabels, (label) => push(at, label));
  w.each(d.series, (row) => {
    let said = '';
    readItems(w.out, row.points, (point, i) => {
      const text = w.text([i < at.length ? at[i] : '', recordOf(point)?.y ?? point], ' ');
      if (text) said += (said ? ', ' : '') + text;
    });
    w.say(joined([w.words(row.label), said], ': '));
  });
}
const GIT = /^(?:diff --git |index [\da-f]+\.\.|--- |\+\+\+ )/;
/** The changed lines without git's own header. @type {Read} */
function diff(d, w) {
  w.line(d.file);
  const rows = rowsOf(w.within(d.diff));
  let text = '';
  for (let i = 0; i < rows.length; i++) if (!matches(GIT, rows[i])) text += (text ? '\n' : '') + rows[i];
  w.line(text);
}
/** @type {Read} */
function endpoint(d, w) {
  w.join([d.method, d.path], ' ');
  w.many(d.summary ?? d.description);
  w.each(d.params, (row) => w.say(joined([w.words(row.name),
    w.text([row.in, row.type, row.required === true ? 'required' : '', row.description], ', ')], ': ')));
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
  readItems(w.out, d.columns, (item) => {
    const column = recordOf(item);
    w.many(column ? inside(column) : item);
  });
}

const NAMES = ['overline', 'kicker', 'eyebrow', 'label', 'title', 'heading', 'headline', 'name', 'subtitle',
  'subheading', 'lead', 'summary', 'intro', 'question', 'prompt', 'quote', 'text', 'content', 'value', 'unit', 'body',
  'description', 'detail', 'message', 'answer', 'items', 'rows', 'cells', 'columns', 'nodes', 'steps', 'tabs',
  'entries', 'sections', 'slots', 'blocks', 'children', 'child', 'caption', 'legend', 'footer', 'cite', 'attribution',
  'author'];
/** Notes, comments and remarks are left out on purpose: they are as often for the people behind the page.
 * @type {Read} */
function other(d, w) {
  for (let i = 0; i < NAMES.length; i++) w.loose(d[NAMES[i]]);
}

/** @type {Readonly<Record<string, Read>>} */
const READ = Object.freeze(Object.assign(Object.create(null), {
  paragraph: prose, heading: prose, ingress: prose, eyebrow: prose, pullquote: prose, 'rich-text': prose, text: prose,
  body: prose, quote, blockquote: quote, note, notes: rows('items', note), footnote: rows('notes', prose), callout,
  byline(d, w) {
    /** @type {string[]} */ const parts = [];
    readItems(w.out, d.items, (item) => push(parts, w.words(item)));
    w.say(parts.length ? joined(parts, ' · ') : w.words(own(d)));
  },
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
  'gauge-list': rows('rows', (d, w) => w.say(joined([w.words(d.label), w.text([d.value, d.note], ', ')], ': '))),
  code: (d, w) => w.line(d.code ?? d.value ?? own(d)), equation: (d, w) => w.line(d.tex ?? own(d)),
  'code-tabs': rows('tabs', (d, w) => { w.line(d.label); w.line(d.code ?? d.value ?? own(d)); }),
  diagram: (d, w) => { w.line(d.title); w.line(d.source ?? d.code ?? own(d)); w.line(d.caption); },
  filetree: (d, w) => { w.line(d.title); w.line(own(d)); w.line(d.legend); },
}));

/** Whether the type's own words are listed here. @param {unknown} type */
export const isKnown = (type) => typeof type === 'string' && READ[type] !== undefined;
/** @param {unknown} type */
export const isProse = (type) => listed(PROSE, type);

/** The types that keep more words of their own beside the ones a field fills. */
const BESIDE = names(['quote', 'blockquote', 'callout', 'note', 'custom']);
/** A block whose field has given it `words`: they stand once, in place of what was stored. A type with other words
 * of its own keeps those; any other type is those words. @param {Data} d @param {unknown} words @returns {Data} */
export function filled(d, words) {
  const { binding: _, content: __, ...rest } = d;
  return isKnown(d.type) && !listed(BESIDE, d.type)
    ? { ...(d.id !== undefined && { id: d.id }), type: 'paragraph', text: words } : { ...rest, text: words };
}

/** The block's words as lines of runs, in reading order. Never throws. `short`: enough for its name.
 * @param {unknown} block @param {boolean} [short] */
export function plainLines(block, short = false) {
  const out = newOut(short);
  new Walk({ read: READ, prose: PROSE, other, filled }, out).block(block);
  return out;
}
