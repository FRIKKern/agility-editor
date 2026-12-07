import { bindingFinding, fieldPath, isFieldType, isRecord, projectBlock } from '../model/binding.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocSchema} Schema */
/** @typedef {import('../model/binding.js').DocValues} Values */
/** @typedef {{ blocks?: readonly Block[], sections?: readonly { blocks: readonly Block[] }[] }} Source */
/** @typedef {{ webWords?: number, mailHtmlBytes?: number, mailTables?: number, tuiRows?: number }} Budgets */
/** @typedef {{ doc?: Values, schema?: Schema, wordsPerMinute?: number, tuiColumns?: number,
 *   budgets?: Budgets }} Options */

const WORDS = new Intl.Segmenter('en', { granularity: 'word' });
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });
const UTF8 = new TextEncoder();
const ESCAPED = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' };
const MEDIA = new Set(['figure', 'image', 'video', 'audio', 'media']);
const LINKS = new Set(['action', 'link', 'button']);
const TABLE_BYTES = 144;
const BLOCK_BYTES = 56;
const MEDIA_BYTES = 80;
const LINK_BYTES = 16;
const FIELD_BYTES = 35;
const DEFAULT_MAIL_BYTES = 102 * 1024;
const DEFAULT_TUI_ROWS = 24;

// Common double-width CJK and fullwidth forms, plus emoji displayed as a single grapheme.
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff01-\uff60\uffe0-\uffe6]/u;
const WIDE_SUPPLEMENT = /[\u{20000}-\u{3fffd}\p{Emoji_Presentation}\ufe0f\u20e3]/u;

/** @param {unknown} value */
function record(value) {
  return isRecord(value) ? value : {};
}

/** @param {unknown} value @returns {string} */
function plainText(value) {
  if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return value.map(plainText).join('');
  const data = record(value);
  if (Array.isArray(data.blocks)) return data.blocks.map(plainText).join('\n');
  const child = data.heading ?? data.text ?? data.content ?? data.body ?? data.inline ?? data.children;
  return child == null ? '' : plainText(child);
}

/** @param {Values} data */
function mediaOf(data) {
  const child = record(data.child);
  const content = record(data.content);
  const src = data.src ?? content.src ?? child.src ?? (typeof data.content === 'string' ? data.content : '');
  const alt = plainText(data.alt ?? content.alt ?? child.alt);
  const caption = plainText(data.caption ?? content.caption ?? child.caption ?? data.text);
  return { src, alt, caption };
}

/** @param {Values} data */
function cardOf(data) {
  const slots = record(data.slots);
  const picture = data.media ?? slots.media;
  const action = record(data.action ?? slots.action);
  const media = isRecord(picture) ? [mediaOf(picture)] : [];
  const copy = [plainText(data.heading ?? data.title ?? slots.title),
    plainText(data.text ?? data.body ?? data.content ?? slots.body),
    ...media.map(({ caption }) => caption), plainText(action.label ?? action.text)];
  return { copy, media, links: [action.href] };
}

/** @param {Block} block @param {Block} view */
function contentOf(block, view) {
  const live = view !== block ? view.content : undefined;
  if (MEDIA.has(block.type)) {
    const media = mediaOf(view);
    return { copy: [media.caption], media: [media], links: [] };
  }
  if (LINKS.has(block.type)) {
    return { copy: [plainText(block.label ?? block.text ?? block.content)], media: [], links: [live ?? block.href] };
  }
  if (block.type === 'cards' || block.type === 'card') {
    const items = Array.isArray(view.items) ? view.items.map(record) : [view];
    const cards = items.map(cardOf);
    return {
      copy: cards.flatMap(({ copy }) => copy), media: cards.flatMap(({ media }) => media),
      links: cards.flatMap(({ links }) => links),
    };
  }
  const slots = record(view.slots);
  const label = block.type === 'heading' ? view.label : undefined;
  const copy = [plainText(live ?? view.heading ?? view.text ?? view.content ?? slots.body ?? label)];
  if (block.type === 'quote') copy.push(plainText(view.attribution));
  if (block.type === 'callout') copy.unshift(plainText(view.title));
  return { copy, media: [], links: [] };
}

/** Count UTF-8 bytes of character data in the estimated HTML. @param {unknown} value */
function htmlBytes(value) {
  return typeof value === 'string'
    ? UTF8.encode(value.replace(/[&<>"'\r]/g, (char) => ESCAPED[char])).length : 0;
}

/** Estimate hard wrapping by terminal cells, preserving explicit line breaks. @param {string} text */
function wrappedRows(text, /** @type {number} */ columns) {
  let rows = 0;
  for (const line of text.split(/\r\n|[\n\r\u2028\u2029]/u)) {
    let cells = 0;
    rows++;
    for (const { segment } of GRAPHEMES.segment(line)) {
      const width = Math.min(columns, WIDE.test(segment) || WIDE_SUPPLEMENT.test(segment) ? 2 : 1);
      if (cells + width > columns) {
        rows++;
        cells = 0;
      }
      cells += width;
    }
  }
  return rows;
}

/**
 * Estimate budgets for a Web document (a block list or a list of sections). Web counts authored blocks and their
 * visible copy after field resolution. Graphemes include whitespace within copy; reading minutes are fractional.
 * Field coverage is distinct valid schema attachments over distinct valid declarations (zero for an empty schema).
 * Mail assumes one presentation table per nonempty section (or flat list), plus each authored table. Its byte
 * estimate includes escaped text and attributes. TUI assumes stacked panes with an ID row, optional field row,
 * and wrapped copy and media alternatives. The default budgets are 102 KiB for Mail and 24 rows at 80 columns.
 * @param {Source} source @param {Options} [options]
 */
export function reportDocStats(source, { doc = {}, schema, wordsPerMinute = 200, tuiColumns = 80, budgets = {} } = {}) {
  if (!Number.isSafeInteger(wordsPerMinute) || wordsPerMinute < 1)
    throw new RangeError('wordsPerMinute must be a positive integer');
  if (!Number.isSafeInteger(tuiColumns) || tuiColumns < 1)
    throw new RangeError('tuiColumns must be a positive integer');
  const lists = source.sections?.map(({ blocks }) => blocks) ?? [source.blocks ?? []];
  const declared = new Set(schema?.fields?.filter(({ name, type }) => fieldPath(name) && isFieldType(type))
    .map(({ name }) => name));
  const bound = new Set();
  const web = { words: 0, graphemes: 0, readingMinutes: 0, blocks: 0, headings: 0, media: 0,
    fields: { declared: declared.size, bound: 0, boundBlocks: 0, coverageRatio: 0 } };
  const mail = { estimatedHtmlBytes: 0, estimatedTables: 0 };
  const tui = { columns: tuiColumns, estimatedRows: 0 };

  /** @param {readonly Block[]} blocks @param {boolean} [wrap] */
  function visit(blocks, wrap = false) {
    if (wrap && blocks.some(({ type }) => type !== 'section')) {
      mail.estimatedTables++;
      mail.estimatedHtmlBytes += TABLE_BYTES;
    }
    for (const block of blocks) {
      const children = Array.isArray(block.blocks) ? block.blocks : [];
      if (block.type === 'section') {
        visit(children, true);
        continue;
      }

      const field = block.binding?.field;
      const valid = fieldPath(field) && (!schema || (declared.has(field) && !bindingFinding(block, schema, 'binding')));
      if (valid && schema) {
        bound.add(field);
        web.fields.boundBlocks++;
      }
      const view = valid ? projectBlock(block, doc) : block;
      const { copy, media, links } = contentOf(block, view);

      web.blocks++;
      if (block.type === 'heading') web.headings++;
      web.media += media.length;
      if (block.type === 'table') {
        mail.estimatedTables++;
        mail.estimatedHtmlBytes += TABLE_BYTES;
        const rows = block.rows ?? record(block.content).rows;
        if (Array.isArray(rows)) {
          for (const row of rows) {
            const cells = Array.isArray(row) ? row : record(row).cells;
            if (!Array.isArray(cells)) continue;
            for (const cell of cells) copy.push(plainText(cell));
            mail.estimatedHtmlBytes += 9 + cells.length * 9;
          }
        }
      }

      let contentRows = 0;
      for (const text of copy) {
        if (!text) continue;
        for (const { isWordLike } of WORDS.segment(text)) if (isWordLike) web.words++;
        for (const _ of GRAPHEMES.segment(text)) web.graphemes++;
        mail.estimatedHtmlBytes += htmlBytes(text);
        contentRows += wrappedRows(text, tuiColumns);
      }
      mail.estimatedHtmlBytes += BLOCK_BYTES + htmlBytes(block.id);
      for (const href of links) mail.estimatedHtmlBytes += LINK_BYTES + htmlBytes(href);
      for (const { src, alt } of media) {
        mail.estimatedHtmlBytes += MEDIA_BYTES + htmlBytes(src) + htmlBytes(alt);
        if (alt) contentRows += wrappedRows(alt, tuiColumns);
      }
      if (valid) mail.estimatedHtmlBytes += FIELD_BYTES + htmlBytes(field);
      tui.estimatedRows += 1 + Number(Boolean(valid)) + Math.max(1, contentRows);
      visit(children);
    }
  }

  for (const blocks of lists) visit(blocks, true);

  web.readingMinutes = web.words / wordsPerMinute;
  web.fields.bound = bound.size;
  web.fields.coverageRatio = declared.size ? bound.size / declared.size : 0;

  /** @type {{ surface: 'web' | 'mail' | 'tui', metric: string, actual: number, limit: number }[]} */
  const overBudget = [];
  const checks = /** @type {const} */ ([
    ['web', 'words', web.words, budgets.webWords],
    ['mail', 'estimatedHtmlBytes', mail.estimatedHtmlBytes, budgets.mailHtmlBytes ?? DEFAULT_MAIL_BYTES],
    ['mail', 'estimatedTables', mail.estimatedTables, budgets.mailTables],
    ['tui', 'estimatedRows', tui.estimatedRows, budgets.tuiRows ?? DEFAULT_TUI_ROWS],
  ]);
  for (const [surface, metric, actual, limit] of checks) {
    if (limit === undefined) continue;
    if (!Number.isSafeInteger(limit) || limit < 0)
      throw new RangeError(`${metric} budget must be a nonnegative integer`);
    if (actual > limit) overBudget.push({ surface, metric, actual, limit });
  }
  return { web, mail, tui, overBudget };
}
