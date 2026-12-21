// Headless planning estimates for Universal Block copy and direction-sensitive layout.
// Options, audit inputs and fit items are read once as own enumerable data (own-data.js): a getter never runs, an
// inherited or hidden key never counts, and a proxy a trap makes unreadable is refused with this module's own error.
// They run beside page code that may replace a String, RegExp, Map, Set, Array, Math, Number or Intl member, so each
// is taken once at load (here and in locale-tag.js) and every loop is indexed.
import {
  apply, codeAt, cut, holds, lookup, matches, parseTag, push, run, ARABIC_SCRIPT, DENSE_SCRIPT, EXPANSION,
  LANGUAGE_SCRIPT, REGIONAL_SCRIPT, RTL_SCRIPTS, UNSPECIFIED_SCRIPTS,
} from './locale-tag.js';
import { ownData, ownItems, ownLength } from './own-data.js';

/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {{ surface?: Surface | 'mail', pseudo?: boolean }} LocaleOptions */
/** @typedef {LocaleOptions & { localized?: boolean }} ExpansionOptions */
/** @typedef {Readonly<{ id: string, text: string, columns: number, lines?: number,
 *   mirrored?: boolean, localized?: boolean }>} FitItem */
/** @typedef {{ code: 'clipped-label' | 'text-overflow' | 'cjk-width-overflow' | 'rtl-mirroring-required',
 *   id: string }} Finding */
/** @typedef {ReturnType<typeof hintsFor>} Hints */

const SavedTypeError = TypeError, SavedRangeError = RangeError, isSafeInteger = Number.isSafeInteger;
const isFinite = Number.isFinite, round = Math.round, ceil = Math.ceil, floor = Math.floor, max = Math.max;
const lower = String.prototype.toLowerCase, trim = String.prototype.trim;
const GRAPHEMES = new Intl.Segmenter('en', /** @type {Intl.SegmenterOptions} */ (
  /** @type {unknown} */ ({ __proto__: null, granularity: 'grapheme' })));
const segment = Intl.Segmenter.prototype.segment;
const PROBE = apply(segment, GRAPHEMES, ['']);
const segments = PROBE[Symbol.iterator];
const nextSegment = Object.getPrototypeOf(apply(segments, PROBE, [])).next;
const WINDOWS_PSEUDO = /^qps-(ploc|ploca|plocm)(?:-|$)/i;
const INVISIBLE = /^[\p{Cc}\p{Mark}\p{Default_Ignorable_Code_Point}]+$/u;
const CJK_WIDE = /[ᄀ-ᅟ〈〉⺀-꓏가-힣豈-﫿]/u;
const CJK_FORMS = /[︐-︙︰-﹯！-｠￠-￦]/u;
const CJK_SUPPLEMENT = /[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}\u{20000}-\u{3fffd}]/u;
const WIDE_EMOJI = /\p{Emoji_Presentation}|⃣|\p{Emoji}️/u;

/** A record's own data: none for undefined, refused for anything a trap makes unreadable. @param {unknown} value
 * @param {string} what */
function readRecord(value, what) {
  const data = ownData(value === undefined ? null : value);
  if (data === null) throw new SavedTypeError(`Expected readable ${what}`);
  return data;
}

/** @param {unknown} locale @param {unknown} surfaceOption @param {unknown} pseudoOption */
function hintsFor(locale, surfaceOption = 'web', pseudoOption = false) {
  const surface = surfaceOption === 'mail' ? 'email' : surfaceOption;
  if (surface !== 'web' && surface !== 'email' && surface !== 'tui') {
    throw new SavedRangeError('Unsupported Tier-1 surface');
  }
  const tag = parseTag(locale);
  const language = tag.profileLanguage, region = tag.region;
  const usualScript = lookup(REGIONAL_SCRIPT, `${language}-${region}`) ?? lookup(LANGUAGE_SCRIPT, language) ??
    (holds(ARABIC_SCRIPT, language) ? 'Arab' : null);
  const profileScript = tag.script && !holds(UNSPECIFIED_SCRIPTS, tag.script) ? tag.script : usualScript;
  const windows = run(WINDOWS_PSEUDO, tag.locale);
  const windowsPseudo = windows === null ? undefined : apply(lower, windows[1], []);
  const pseudoLocale = !!windowsPseudo || (language === 'en' && region === 'XA') ||
    (language === 'ar' && region === 'XB');
  const pseudo = !!pseudoOption || pseudoLocale;
  const dense = lookup(DENSE_SCRIPT, profileScript);
  const direction = windowsPseudo === 'plocm' || holds(RTL_SCRIPTS, profileScript) ? 'rtl' : 'ltr';
  const percent = pseudo ? 170 : dense ?? lookup(EXPANSION, language) ?? 125;
  return {
    locale: tag.locale, language: tag.language, region, script: tag.script ?? usualScript, surface, direction, pseudo,
    expansionRatio: percent / 100,
    unit: surface === 'tui' ? 'cell' : 'grapheme', widthUnits: surface === 'tui' && dense ? 2 : 1,
  };
}

/** Resolve the target spelling, script, direction and translation budget using fixed locale profiles.
 * Scrt is retained as an explicit placeholder and uses the locale's usual script for fit and direction.
 * @param {string} [locale] @param {LocaleOptions} [options]
 */
export function resolveLocaleHints(locale, options) {
  const data = readRecord(options, 'locale options');
  return hintsFor(locale, data.surface, data.pseudo);
}

/** @param {number[]} widths @param {number} columns @param {number} [extra] */
function wrappedRows(widths, columns, extra = 0) {
  let rows = 1;
  let used = 0;
  for (let i = 0; i < widths.length; i++) {
    const width = widths[i];
    if (width > columns) return Infinity;
    if (used + width > columns) {
      rows++;
      used = 0;
    }
    used += width;
  }
  return rows + ceil(max(0, used + extra - columns) / columns);
}

/** @param {string} line @param {Hints} hints @param {boolean} localized @param {number} columns */
function measureLine(line, hints, localized, columns) {
  const terminal = hints.surface === 'tui';
  /** @type {number[]} */ const widths = [], narrowWidths = [];
  let sourceWidth = 0;
  const iterator = apply(segments, apply(segment, GRAPHEMES, [line]), []);
  for (let step = apply(nextSegment, iterator, []); step.done !== true; step = apply(nextSegment, iterator, [])) {
    const glyph = step.value.segment;
    if (matches(INVISIBLE, glyph)) continue;
    const cjk = terminal && (matches(CJK_WIDE, glyph) || matches(CJK_FORMS, glyph) || matches(CJK_SUPPLEMENT, glyph));
    const cells = cjk || (terminal && matches(WIDE_EMOJI, glyph)) ? 2 : 1;
    push(widths, cells);
    push(narrowWidths, cjk ? 1 : cells);
    sourceWidth += cells;
  }
  const sourceLength = widths.length;
  const percent = round(hints.expansionRatio * 100);
  const expandedLength = localized ? sourceLength : ceil(sourceLength * percent / 100);
  if (!terminal) {
    const rows = max(1, ceil(expandedLength / columns));
    return { sourceLength, expandedLength, sourceWidth, expandedWidth: expandedLength, rows, rowsWithoutCjk: rows };
  }
  const cjkProjection = !localized && hints.widthUnits === 2 ? expandedLength : 0;
  const extra = cjkProjection ? 0 : max(0, expandedLength - sourceLength);
  const cjkRows = cjkProjection ? ceil(cjkProjection / floor(columns / 2)) : 1;
  return {
    sourceLength, expandedLength, sourceWidth,
    expandedWidth: max(sourceWidth + extra, cjkProjection * 2),
    rows: max(wrappedRows(widths, columns, extra), cjkRows),
    rowsWithoutCjk: max(wrappedRows(narrowWidths, columns, extra), ceil(cjkProjection / columns)),
  };
}

/** The text's hard lines, cut at CRLF, CR, LF, LS and PS, each tab read as a space. @param {string} text */
function hardLines(text) {
  /** @type {string[]} */ const lines = [];
  let line = '';
  for (let i = 0; i < text.length; i++) {
    const code = codeAt(text, i);
    if (code === 13 || code === 10 || code === 8232 || code === 8233) {
      push(lines, line);
      line = '';
      if (code === 13 && i + 1 < text.length && codeAt(text, i + 1) === 10) i++;
    } else line += code === 9 ? ' ' : cut(text, i, i + 1);
  }
  push(lines, line);
  return lines;
}

/** @param {unknown} text @param {Hints} hints @param {boolean} localized @param {number} [columns] */
function measureText(text, hints, localized, columns = Infinity) {
  if (typeof text !== 'string') throw new SavedTypeError('Expected text');
  let sourceLength = 0, expandedLength = 0, sourceWidth = 0, expandedWidth = 0, rows = 0, rowsWithoutCjk = 0;
  const lines = hardLines(text);
  for (let i = 0; i < lines.length; i++) {
    const sizes = measureLine(lines[i], hints, localized, columns);
    sourceLength += sizes.sourceLength;
    expandedLength += sizes.expandedLength;
    sourceWidth = max(sourceWidth, sizes.sourceWidth);
    expandedWidth = max(expandedWidth, sizes.expandedWidth);
    rows += sizes.rows;
    rowsWithoutCjk += sizes.rowsWithoutCjk;
  }
  return { estimate: { sourceLength, expandedLength, sourceWidth, expandedWidth }, rows, rowsWithoutCjk };
}

/** Lengths count visible graphemes across hard lines. Widths describe the widest hard line in the surface's unit.
 * Set localized for copy already in the target language. Terminal estimates also reserve room for existing glyphs.
 * @param {string} text @param {string} [locale] @param {ExpansionOptions} [options]
 */
export function estimateExpansion(text, locale, options) {
  const data = readRecord(options, 'locale options');
  const hints = hintsFor(locale, data.surface, data.pseudo);
  return { hints, ...measureText(text, hints, !!data.localized).estimate };
}

/** Audit fixed per-block budgets in input order. Columns are grapheme slots on Web/Email and cells on TUI.
 * A one-line budget is a label. Larger budgets allow glyph wrapping and preserve explicit line breaks.
 * Set mirrored when a layout already follows RTL reading order. A null requiredLines means a glyph cannot fit.
 * A hole, an accessor or an unreadable item in `items` is no fit item.
 * @param {LocaleOptions & { locale?: string, items: readonly FitItem[] }} input
 */
export function auditLocaleFit(input) {
  const data = readRecord(input, 'locale fit input');
  const length = ownLength(data.items), items = ownItems(data.items);
  if (length < 0) throw new SavedTypeError('Expected an array of locale fit items');
  const hints = hintsFor(data.locale, data.surface, data.pseudo);
  /** @type {Finding[]} */
  const findings = [];
  /** @type {(ReturnType<typeof measureText>['estimate'] & { id: string, columns: number, lines: number,
   *   requiredLines: number | null })[]} */
  const measurements = [];
  for (let i = 0; i < length; i++) {
    const item = (i < items.length && items[i][0] === i ? ownData(items[i][1]) : null) ?? ownData(null);
    const id = item.id;
    if (typeof id !== 'string' || apply(trim, id, []) === '') throw new SavedTypeError('Expected a fit item ID');
    const columns = item.columns, lines = item.lines === undefined ? 1 : item.lines;
    if (typeof columns !== 'number' || !isSafeInteger(columns) || columns < 1
      || typeof lines !== 'number' || !isSafeInteger(lines) || lines < 1) {
      throw new SavedRangeError('Expected positive integer columns and lines');
    }
    const { estimate, rows, rowsWithoutCjk } = measureText(item.text, hints, !!item.localized, columns);
    if (rows > lines) {
      push(findings, { id, code: lines === 1 ? 'clipped-label' : 'text-overflow' });
      if (hints.surface === 'tui' && rowsWithoutCjk <= lines) push(findings, { id, code: 'cjk-width-overflow' });
    }
    if (hints.direction === 'rtl' && !item.mirrored) push(findings, { id, code: 'rtl-mirroring-required' });
    push(measurements, { id, columns, lines, requiredLines: isFinite(rows) ? rows : null, ...estimate });
  }
  return { ok: findings.length === 0, hints, measurements, findings };
}
