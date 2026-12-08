// Headless planning estimates for Universal Block copy and direction-sensitive layout.

/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {{ surface?: Surface | 'mail', pseudo?: boolean }} LocaleOptions */
/** @typedef {LocaleOptions & { localized?: boolean }} ExpansionOptions */
/** @typedef {Readonly<{ id: string, text: string, columns: number, lines?: number,
 *   mirrored?: boolean, localized?: boolean }>} FitItem */
/** @typedef {{ code: 'clipped-label' | 'text-overflow' | 'cjk-width-overflow' | 'rtl-mirroring-required',
 *   id: string }} Finding */

const TAG = new RegExp(
  '^([a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4,8})(?:-([a-z]{4}))?(?:-([a-z]{2}|[0-9]{3}))?' +
  '((?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*)((?:-[a-wy-z0-9](?:-[a-z0-9]{2,8})+)*)' +
  '((?:-x(?:-[a-z0-9]{1,8})+)?)$',
);
const LEGACY_LANGUAGE = new Map([['iw', 'he'], ['in', 'id'], ['ji', 'yi']]);
const GRANDFATHERED = new Map([
  ['art-lojban', 'jbo'], ['en-gb-oed', 'en-gb-oxendict'], ['i-ami', 'ami'], ['i-bnn', 'bnn'],
  ['i-hak', 'hak'], ['i-klingon', 'tlh'], ['i-lux', 'lb'], ['i-navajo', 'nv'], ['i-pwn', 'pwn'],
  ['i-tao', 'tao'], ['i-tay', 'tay'], ['i-tsu', 'tsu'], ['no-bok', 'nb'], ['no-nyn', 'nn'],
  ['sgn-be-fr', 'sfb'], ['sgn-be-nl', 'vgt'], ['sgn-ch-de', 'sgg'], ['zh-guoyu', 'cmn'],
  ['zh-hakka', 'hak'], ['zh-min-nan', 'nan'], ['zh-xiang', 'hsn'],
]);
const NONSTANDARD_GRAMMAR_TAGS = new Set(['i-default', 'i-enochian', 'i-mingo']);
const UNSPECIFIED_SCRIPTS = new Set(['Scrt', 'Zinh', 'Zyyy', 'Zzzz']);
const RTL_SCRIPTS = new Set(('Adlm Arab Armi Avst Chrs Elym Hatr Hebr Hung Khar Lydi Mand Mani Mend Merc Mero ' +
  'Narb Nbat Nkoo Orkh Ougr Palm Phli Phlp Phnx Prti Rohg Samr Sarb Sogd Sogo Syrc Thaa Yezi').split(' '));
const ARABIC_SCRIPT = new Set('ar bal bcc bgn ckb fa khw ks lrc mzn pnb ps sd ug ur'.split(' '));
const LANGUAGE_SCRIPT = new Map([
  ['he', 'Hebr'], ['yi', 'Hebr'], ['arc', 'Armi'], ['dv', 'Thaa'], ['nqo', 'Nkoo'], ['rhg', 'Rohg'], ['syr', 'Syrc'],
  ['ja', 'Jpan'], ['ko', 'Kore'], ['yue', 'Hant'], ['zh', 'Hans'], ['cmn', 'Hans'], ['nan', 'Hant'],
]);
const REGIONAL_SCRIPT = new Map([
  ['az-IR', 'Arab'], ['ku-IQ', 'Arab'], ['ku-IR', 'Arab'], ['pa-PK', 'Arab'], ['sd-IN', 'Deva'], ['uz-AF', 'Arab'],
  ['zh-HK', 'Hant'], ['zh-MO', 'Hant'], ['zh-TW', 'Hant'], ['cmn-HK', 'Hant'], ['cmn-MO', 'Hant'], ['cmn-TW', 'Hant'],
]);
const DENSE_SCRIPT = new Map([
  ['Hans', 75], ['Hant', 75], ['Hani', 75], ['Bopo', 75],
  ['Jpan', 80], ['Hrkt', 80], ['Hira', 80], ['Kana', 80], ['Kore', 85], ['Hang', 85],
]);
const EXPANSION = new Map([
  ['en', 100], ['de', 140], ['fi', 140], ['fr', 130], ['es', 130], ['it', 130], ['pt', 130],
  ['nl', 130], ['pl', 135], ['ru', 135], ['sv', 130],
]);
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });
const INVISIBLE = /^[\p{Cc}\p{Mark}\p{Default_Ignorable_Code_Point}]+$/u;
const CJK_WIDE = /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff]/u;
const CJK_FORMS = /[\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/u;
const CJK_SUPPLEMENT = /[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}\u{20000}-\u{3fffd}]/u;
const WIDE_EMOJI = /\p{Emoji_Presentation}|\u20e3|\p{Emoji}\ufe0f/u;

/** @param {unknown} locale */
function parseTag(locale) {
  const value = typeof locale === 'string' ? locale.trim().replace(/_/g, '-').toLowerCase() : '';
  const tag = GRANDFATHERED.get(value) ?? value;
  const fallback = { locale: 'und', language: 'und', script: null, region: null };
  const match = TAG.exec(tag);
  if (NONSTANDARD_GRAMMAR_TAGS.has(tag) || /^x(?:-[a-z0-9]{1,8})+$/.test(tag)) return { ...fallback, locale: tag };
  if (!match) return fallback;
  const [, languageTag, scriptTag, regionTag, variants, extensions, privateUse] = match;
  const variantIds = variants.split('-').slice(1);
  const extensionIds = [...extensions.matchAll(/-([a-wy-z0-9])(?=-)/g)].map((part) => part[1]);
  if (new Set(variantIds).size !== variantIds.length || new Set(extensionIds).size !== extensionIds.length) {
    return fallback;
  }
  const [primary, ...extlangs] = languageTag.split('-');
  const language = LEGACY_LANGUAGE.get(primary) ?? primary;
  const script = scriptTag ? scriptTag[0].toUpperCase() + scriptTag.slice(1) : null;
  const region = regionTag?.toUpperCase() ?? null;
  const base = [language, ...extlangs, script, region].filter(Boolean).join('-');
  const profileLanguage = language === 'zh' && LANGUAGE_SCRIPT.has(extlangs[0]) ? extlangs[0] : language;
  return { locale: base + variants + extensions + privateUse, language, profileLanguage, script, region };
}

/** Resolve the target spelling, script, direction and translation budget using fixed locale profiles.
 * Scrt is retained as an explicit placeholder and uses the locale's usual script for fit and direction.
 * @param {string} [locale] @param {LocaleOptions} [options]
 */
export function resolveLocaleHints(locale, { surface = 'web', pseudo = false } = {}) {
  if (surface === 'mail') surface = 'email';
  if (surface !== 'web' && surface !== 'email' && surface !== 'tui') throw new RangeError('Unsupported Tier-1 surface');
  const tag = parseTag(locale);
  const { profileLanguage: language = tag.language, region, ...base } = tag;
  const usualScript = REGIONAL_SCRIPT.get(`${language}-${region}`) ?? LANGUAGE_SCRIPT.get(language) ??
    (ARABIC_SCRIPT.has(language) ? 'Arab' : null);
  const profileScript = tag.script && !UNSPECIFIED_SCRIPTS.has(tag.script) ? tag.script : usualScript;
  const windowsPseudo = /^qps-(ploc|ploca|plocm)(?:-|$)/i.exec(tag.locale)?.[1].toLowerCase();
  const pseudoLocale = Boolean(windowsPseudo) || (language === 'en' && region === 'XA') ||
    (language === 'ar' && region === 'XB');
  const pseudoMode = pseudo || pseudoLocale;
  const dense = DENSE_SCRIPT.get(profileScript);
  const direction = windowsPseudo === 'plocm' || RTL_SCRIPTS.has(profileScript) ? 'rtl' : 'ltr';
  const percent = pseudoMode ? 170 : dense ?? EXPANSION.get(language) ?? 125;
  return {
    ...base, region, script: tag.script ?? usualScript, surface, direction, pseudo: pseudoMode,
    expansionRatio: percent / 100,
    unit: surface === 'tui' ? 'cell' : 'grapheme', widthUnits: surface === 'tui' && dense ? 2 : 1,
  };
}

/** @param {number[]} widths @param {number} columns @param {number} [extra] */
function wrappedRows(widths, columns, extra = 0) {
  let rows = 1;
  let used = 0;
  for (const width of widths) {
    if (width > columns) return Infinity;
    if (used + width > columns) {
      rows++;
      used = 0;
    }
    used += width;
  }
  return rows + Math.ceil(Math.max(0, used + extra - columns) / columns);
}

/** @param {string} line @param {ReturnType<typeof resolveLocaleHints>} hints
 * @param {boolean} localized @param {number} columns */
function measureLine(line, hints, localized, columns) {
  const terminal = hints.surface === 'tui';
  const glyphs = [];
  for (const { segment } of GRAPHEMES.segment(line.replace(/\t/g, ' '))) {
    if (INVISIBLE.test(segment)) continue;
    const cjk = terminal && (CJK_WIDE.test(segment) || CJK_FORMS.test(segment) || CJK_SUPPLEMENT.test(segment));
    const cells = cjk || (terminal && WIDE_EMOJI.test(segment)) ? 2 : 1;
    glyphs.push({ cells, cjk });
  }
  const sourceLength = glyphs.length;
  const percent = Math.round(hints.expansionRatio * 100);
  const expandedLength = localized ? sourceLength : Math.ceil(sourceLength * percent / 100);
  const widths = glyphs.map(({ cells }) => cells);
  const sourceWidth = widths.reduce((sum, width) => sum + width, 0);
  if (!terminal) {
    const rows = Math.max(1, Math.ceil(expandedLength / columns));
    return { sourceLength, expandedLength, sourceWidth, expandedWidth: expandedLength, rows, rowsWithoutCjk: rows };
  }
  const cjkProjection = !localized && hints.widthUnits === 2 ? expandedLength : 0;
  const extra = cjkProjection ? 0 : Math.max(0, expandedLength - sourceLength);
  const cjkRows = cjkProjection ? Math.ceil(cjkProjection / Math.floor(columns / 2)) : 1;
  const narrowWidths = glyphs.map(({ cells, cjk }) => cjk ? 1 : cells);
  return {
    sourceLength, expandedLength, sourceWidth,
    expandedWidth: Math.max(sourceWidth + extra, cjkProjection * 2),
    rows: Math.max(wrappedRows(widths, columns, extra), cjkRows),
    rowsWithoutCjk: Math.max(wrappedRows(narrowWidths, columns, extra), Math.ceil(cjkProjection / columns)),
  };
}

/** @param {string} text @param {ReturnType<typeof resolveLocaleHints>} hints
 * @param {boolean} localized @param {number} [columns] */
function measureText(text, hints, localized, columns = Infinity) {
  if (typeof text !== 'string') throw new TypeError('Expected text');
  let sourceLength = 0, expandedLength = 0, sourceWidth = 0, expandedWidth = 0, rows = 0, rowsWithoutCjk = 0;
  for (const line of text.split(/\r\n|[\r\n\u2028\u2029]/u)) {
    const sizes = measureLine(line, hints, localized, columns);
    sourceLength += sizes.sourceLength;
    expandedLength += sizes.expandedLength;
    sourceWidth = Math.max(sourceWidth, sizes.sourceWidth);
    expandedWidth = Math.max(expandedWidth, sizes.expandedWidth);
    rows += sizes.rows;
    rowsWithoutCjk += sizes.rowsWithoutCjk;
  }
  return { estimate: { sourceLength, expandedLength, sourceWidth, expandedWidth }, rows, rowsWithoutCjk };
}

/** Lengths count visible graphemes across hard lines. Widths describe the widest hard line in the surface's unit.
 * Set localized for copy already in the target language. Terminal estimates also reserve room for existing glyphs.
 * @param {string} text @param {string} [locale] @param {ExpansionOptions} [options]
 */
export function estimateExpansion(text, locale, { localized = false, ...options } = {}) {
  const hints = resolveLocaleHints(locale, options);
  return { hints, ...measureText(text, hints, localized).estimate };
}

/** Audit fixed per-block budgets in input order. Columns are grapheme slots on Web/Email and cells on TUI.
 * A one-line budget is a label. Larger budgets allow glyph wrapping and preserve explicit line breaks.
 * Set mirrored when a layout already follows RTL reading order. A null requiredLines means a glyph cannot fit.
 * @param {LocaleOptions & { locale?: string, items: readonly FitItem[] }} input
 */
export function auditLocaleFit({ locale, items, ...options }) {
  if (!Array.isArray(items)) throw new TypeError('Expected an array of locale fit items');
  const hints = resolveLocaleHints(locale, options);
  /** @type {Finding[]} */
  const findings = [];
  const measurements = Array.from(items, (item) => {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) throw new TypeError('Expected a fit item ID');
    const { id, text, columns, lines = 1, mirrored = false, localized = false } = item;
    if (!Number.isSafeInteger(columns) || columns < 1 || !Number.isSafeInteger(lines) || lines < 1) {
      throw new RangeError('Expected positive integer columns and lines');
    }
    const { estimate, rows, rowsWithoutCjk } = measureText(text, hints, localized, columns);
    if (rows > lines) {
      findings.push({ id, code: lines === 1 ? 'clipped-label' : 'text-overflow' });
      if (hints.surface === 'tui' && rowsWithoutCjk <= lines) findings.push({ id, code: 'cjk-width-overflow' });
    }
    if (hints.direction === 'rtl' && !mirrored) findings.push({ id, code: 'rtl-mirroring-required' });
    return { id, columns, lines, requiredLines: Number.isFinite(rows) ? rows : null, ...estimate };
  });
  return { ok: findings.length === 0, hints, measurements, findings };
}
