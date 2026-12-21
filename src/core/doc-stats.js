import { bindingFinding, fieldPath, isFieldType, projectBlock } from '../model/binding.js';
import { wrap } from '../ops/tui-cells.js';
import {
  copier, countSegments, EMPTY, htmlBytes, isList, isRecord, linesOf, newRecord, plainText, positive, put, record,
  refusal, saved,
} from './doc-stats-read.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocSchema} Schema */
/** @typedef {import('../model/binding.js').DocValues} Values */
/** @typedef {{ blocks?: readonly Block[], sections?: readonly { blocks: readonly Block[] }[] }} Source */
/** @typedef {{ webWords?: number, mailHtmlBytes?: number, mailTables?: number, tuiRows?: number }} Budgets */
/** @typedef {{ doc?: Values, schema?: Schema, wordsPerMinute?: number, tuiColumns?: number,
 *   budgets?: Budgets }} Options */
/** @typedef {{ src: unknown, alt: string, caption: string }} Media */
/** @typedef {{ copy: string[], media: Media[], links: unknown[] }} Content */

// Every input is read through doc-stats-read.js: one own-data copy per call, so no getter, prototype member, lying
// list or trap decides an estimate, and no live built-in is called on what the caller passed.
const { apply, isSafeInteger, max, truthy } = saved;
const MEDIA = { __proto__: null, figure: true, image: true, video: true, audio: true, media: true };
const LINKS = { __proto__: null, action: true, link: true, button: true };
const TABLE_BYTES = 144;
const BLOCK_BYTES = 56;
const MEDIA_BYTES = 80;
const LINK_BYTES = 16;
const FIELD_BYTES = 35;
const DEFAULT_MAIL_BYTES = 102 * 1024;
const DEFAULT_TUI_ROWS = 24;

/** Whether a string `key` names an entry of a prototype-free `table`. @param {Record<string, unknown>} table
 * @param {unknown} key */
const listed = (table, key) => typeof key === 'string' && table[key] === true;

/** A copied block, typed as binding.js reads one. @param {unknown} value */
const asBlock = (value) => /** @type {Block} */ (value);

/** The block binding.js projects from `doc`, or the block itself when projecting throws: binding.js assigns onto a
 * plain object, which an inherited setter-less accessor refuses. @param {Record<string, unknown>} block
 * @param {unknown} doc @returns {unknown} */
function project(block, doc) {
  try {
    return projectBlock(asBlock(block), /** @type {Values} */ (doc));
  } catch {
    return block;
  }
}

/** @param {unknown[]} list @param {unknown} value */
const append = (list, value) => put(list, list.length, value);

/** @param {Record<string, unknown>} data @returns {Media} */
function mediaOf(data) {
  const child = record(data.child);
  const content = record(data.content);
  const src = data.src ?? content.src ?? child.src ?? (typeof data.content === 'string' ? data.content : '');
  const alt = plainText(data.alt ?? content.alt ?? child.alt);
  const caption = plainText(data.caption ?? content.caption ?? child.caption ?? data.text);
  return { src, alt, caption };
}

/** @param {Record<string, unknown>} data @param {Content} into */
function cardInto(data, into) {
  const slots = record(data.slots);
  const picture = data.media ?? slots.media;
  const action = record(data.action ?? slots.action);
  append(into.copy, plainText(data.heading ?? data.title ?? slots.title));
  append(into.copy, plainText(data.text ?? data.body ?? data.content ?? slots.body));
  if (isRecord(picture)) {
    const media = mediaOf(picture);
    append(into.copy, media.caption);
    append(into.media, media);
  }
  append(into.copy, plainText(action.label ?? action.text));
  append(into.links, action.href);
}

/** @param {Record<string, unknown>} block @param {Record<string, unknown>} view @returns {Content} */
function contentOf(block, view) {
  const live = view !== block ? view.content : undefined;
  if (listed(MEDIA, block.type)) {
    const media = mediaOf(view);
    return { copy: [media.caption], media: [media], links: [] };
  }
  if (listed(LINKS, block.type)) {
    return { copy: [plainText(block.label ?? block.text ?? block.content)], media: [], links: [live ?? block.href] };
  }
  if (block.type === 'cards' || block.type === 'card') {
    /** @type {Content} */ const cards = { copy: [], media: [], links: [] };
    if (!isList(view.items)) cardInto(view, cards);
    else for (let i = 0; i < view.items.length; i++) cardInto(record(view.items[i]), cards);
    return cards;
  }
  const slots = record(view.slots);
  const label = block.type === 'heading' ? view.label : undefined;
  /** @type {string[]} */ const copy = [];
  if (block.type === 'callout') append(copy, plainText(view.title));
  append(copy, plainText(live ?? view.heading ?? view.text ?? view.content ?? slots.body ?? label));
  if (block.type === 'quote') append(copy, plainText(view.attribution));
  return { copy, media: [], links: [] };
}

/** Wrap copy using pane cell widths, preserving explicit line breaks. @param {string} text */
function wrappedRows(text, /** @type {number} */ columns) {
  const lines = linesOf(text);
  let rows = 0;
  for (let i = 0; i < lines.length; i++) rows += wrap(lines[i], columns).length;
  return rows;
}

/**
 * Estimate budgets for a Web document (a block list or a list of sections). Web counts authored blocks and their
 * visible copy after field resolution. Graphemes include whitespace within copy; reading minutes are fractional.
 * Field coverage is distinct valid schema attachments over distinct valid declarations (zero for an empty schema).
 * Mail assumes one presentation table per nonempty section (or flat list), plus each authored table. Its byte
 * estimate includes escaped text and attributes. TUI assumes stacked panes with an ID row, optional field row,
 * and wrapped copy and media alternatives. The default budgets are 102 KiB for Mail and 24 rows at 80 columns.
 * The source and options are read once, as own data (doc-stats-read.js).
 * @param {Source} source @param {Options} [options]
 */
export function reportDocStats(source, options) {
  const copy = copier();
  const given = copy(source), settings = options === undefined ? EMPTY : record(copy(options));
  const doc = settings.doc === undefined ? newRecord() : settings.doc, schema = settings.schema;
  const budgets = settings.budgets === undefined ? EMPTY : record(settings.budgets);
  const wordsPerMinute = positive(settings.wordsPerMinute, 200, 'wordsPerMinute');
  const tuiColumns = positive(settings.tuiColumns, 80, 'tuiColumns');
  const input = record(given);
  /** @type {unknown[]} */ const lists = [];
  if (input.sections != null) {
    const sections = isList(input.sections) ? input.sections : [];
    for (let i = 0; i < sections.length; i++) append(lists, record(sections[i]).blocks);
  } else append(lists, input.blocks ?? []);
  /** @type {Record<string, unknown>} */ const declared = newRecord(), bound = newRecord();
  let declaredCount = 0, boundCount = 0;
  const fields = isRecord(schema) && isList(schema.fields) ? schema.fields : [];
  for (let i = 0; i < fields.length; i++) {
    const { name, type } = record(fields[i]);
    if (typeof name !== 'string' || !fieldPath(name) || !isFieldType(type) || declared[name] === true) continue;
    put(declared, name, true);
    declaredCount++;
  }
  const web = { words: 0, graphemes: 0, readingMinutes: 0, blocks: 0, headings: 0, media: 0,
    fields: { declared: declaredCount, bound: 0, boundBlocks: 0, coverageRatio: 0 } };
  const mail = { estimatedHtmlBytes: 0, estimatedTables: 0 };
  const tui = { columns: tuiColumns, estimatedRows: 0 };

  /** @param {unknown} given @param {boolean} [tableWrapper] */
  function visit(given, tableWrapper = false) {
    const blocks = isList(given) ? given : [];
    let content = false;
    for (let i = 0; i < blocks.length && tableWrapper && !content; i++) content = record(blocks[i]).type !== 'section';
    if (content) {
      mail.estimatedTables++;
      mail.estimatedHtmlBytes += TABLE_BYTES;
    }
    for (let b = 0; b < blocks.length; b++) {
      const block = record(blocks[b]);
      const children = isList(block.blocks) ? block.blocks : [];
      if (block.type === 'section') {
        visit(children, true);
        continue;
      }

      const bind = record(block.binding).field, field = typeof bind === 'string' ? bind : undefined;
      const valid = field !== undefined && truthy(fieldPath(field))
        && (!schema || (declared[field] === true && !bindingFinding(asBlock(block), schema, 'binding')));
      if (valid && schema) {
        if (bound[field] !== true) boundCount++;
        put(bound, field, true);
        web.fields.boundBlocks++;
      }
      const projected = valid ? project(block, doc) : block;
      const view = projected === block ? block : record(copier(true)(projected));
      const { copy: texts, media, links } = contentOf(block, view);

      web.blocks++;
      if (block.type === 'heading') web.headings++;
      web.media += media.length;
      if (block.type === 'table') {
        mail.estimatedTables++;
        mail.estimatedHtmlBytes += TABLE_BYTES;
        const rows = block.rows ?? record(block.content).rows;
        if (isList(rows)) {
          for (let r = 0; r < rows.length; r++) {
            const cells = isList(rows[r]) ? rows[r] : record(rows[r]).cells;
            if (!isList(cells)) continue;
            for (let c = 0; c < cells.length; c++) append(texts, plainText(cells[c]));
            mail.estimatedHtmlBytes += 9 + cells.length * 9;
          }
        }
      }

      let contentRows = 0;
      for (let t = 0; t < texts.length; t++) {
        const text = texts[t];
        if (!text) continue;
        const counted = countSegments(text);
        web.words += counted.words;
        web.graphemes += counted.graphemes;
        mail.estimatedHtmlBytes += htmlBytes(text);
        contentRows += wrappedRows(text, tuiColumns);
      }
      mail.estimatedHtmlBytes += BLOCK_BYTES + htmlBytes(block.id);
      for (let l = 0; l < links.length; l++) mail.estimatedHtmlBytes += LINK_BYTES + htmlBytes(links[l]);
      for (let m = 0; m < media.length; m++) {
        const { src, alt } = media[m];
        mail.estimatedHtmlBytes += MEDIA_BYTES + htmlBytes(src) + htmlBytes(alt);
        if (alt) contentRows += wrappedRows(alt, tuiColumns);
      }
      if (valid) mail.estimatedHtmlBytes += FIELD_BYTES + htmlBytes(field);
      tui.estimatedRows += 1 + (valid ? 1 : 0) + apply(max, undefined, [1, contentRows]);
      visit(children);
    }
  }

  for (let i = 0; i < lists.length; i++) visit(lists[i], true);

  web.readingMinutes = web.words / wordsPerMinute;
  web.fields.bound = boundCount;
  web.fields.coverageRatio = declaredCount ? boundCount / declaredCount : 0;

  /** @type {{ surface: 'web' | 'mail' | 'tui', metric: string, actual: number, limit: number }[]} */
  const overBudget = [];
  /** @type {['web' | 'mail' | 'tui', string, number, unknown][]} */
  const checks = [
    ['web', 'words', web.words, budgets.webWords],
    ['mail', 'estimatedHtmlBytes', mail.estimatedHtmlBytes, budgets.mailHtmlBytes ?? DEFAULT_MAIL_BYTES],
    ['mail', 'estimatedTables', mail.estimatedTables, budgets.mailTables],
    ['tui', 'estimatedRows', tui.estimatedRows, budgets.tuiRows ?? DEFAULT_TUI_ROWS],
  ];
  for (let i = 0; i < checks.length; i++) {
    const surface = checks[i][0], metric = checks[i][1], actual = checks[i][2], limit = checks[i][3];
    if (limit === undefined) continue;
    if (!apply(isSafeInteger, undefined, [limit]) || /** @type {number} */ (limit) < 0)
      throw refusal(`${metric} budget must be a nonnegative integer`);
    if (actual > /** @type {number} */ (limit)) append(overBudget, { surface, metric, actual, limit });
  }
  return { web, mail, tui, overBudget };
}
