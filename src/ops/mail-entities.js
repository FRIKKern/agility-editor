// The character references the mail grammar (mail-markup.js) reads in attribute values and text, and how each decodes.
// Every built-in decode uses is taken at module load (RegExp exec, String slice, Number.parseInt, String.fromCodePoint,
// Map get and the TypeError it throws), so a page that later replaces one cannot change what a reference decodes to.
// A value that is not a string is refused before any is used, so no proxy trap, replace, valueOf or toString runs.
const apply = Reflect.apply, freeze = Object.freeze, keysOf = Object.keys, join = Array.prototype.join;
const exec = RegExp.prototype.exec;
const sliceText = String.prototype.slice, parseNumber = Number.parseInt, fromCodePoint = String.fromCodePoint;
const getEntry = Map.prototype.get, SavedTypeError = TypeError;

// No prototype, and frozen: a name the regular expression matches is always one of these own keys.
const NAMED_REFERENCES = apply(freeze, undefined, [{
  __proto__: null,
  amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'",
  Tab: '\t', NewLine: '\n', nbsp: '\u00a0', NonBreakingSpace: '\u00a0',
  ensp: '\u2002', emsp: '\u2003', emsp13: '\u2004', emsp14: '\u2005', numsp: '\u2007', puncsp: '\u2008',
  thinsp: '\u2009', ThinSpace: '\u2009', hairsp: '\u200a', VeryThinSpace: '\u200a',
  MediumSpace: '\u205f', ThickSpace: '\u205f\u200a', ZeroWidthSpace: '\u200b', zwnj: '\u200c', zwj: '\u200d',
  colon: ':', sol: '/', bsol: '\\', num: '#', percnt: '%', period: '.', quest: '?', equals: '=', semi: ';',
  commat: '@', plus: '+', comma: ',', lpar: '(', rpar: ')', excl: '!', dollar: '$', lowbar: '_',
  copy: '©', COPY: '©', reg: '®', REG: '®', trade: '™', TRADE: '™', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  cent: '¢', pound: '£', euro: '€', yen: '¥', middot: '·', bull: '•', deg: '°', times: '×', divide: '÷',
}]);
// Legacy Windows-1252 remapping for numeric character references.
const C1_REPLACEMENTS = new Map([
  [0x80, 0x20ac], [0x82, 0x201a], [0x83, 0x0192], [0x84, 0x201e], [0x85, 0x2026], [0x86, 0x2020],
  [0x87, 0x2021], [0x88, 0x02c6], [0x89, 0x2030], [0x8a, 0x0160], [0x8b, 0x2039], [0x8c, 0x0152],
  [0x8e, 0x017d], [0x91, 0x2018], [0x92, 0x2019], [0x93, 0x201c], [0x94, 0x201d], [0x95, 0x2022],
  [0x96, 0x2013], [0x97, 0x2014], [0x98, 0x02dc], [0x99, 0x2122], [0x9a, 0x0161], [0x9b, 0x203a],
  [0x9c, 0x0153], [0x9e, 0x017e], [0x9f, 0x0178],
]);
const NAMES = apply(join, apply(keysOf, undefined, [NAMED_REFERENCES]), ['|']);
export const ATTRIBUTE_REFERENCE = `&(?:#[0-9]+|#[xX][0-9a-fA-F]+|${NAMES});`;
const REFERENCES = new RegExp(ATTRIBUTE_REFERENCE, 'g');

/** What one matched reference decodes to. @param {string} reference */
function decoded(reference) {
  if (reference[1] !== '#') return NAMED_REFERENCES[apply(sliceText, reference, [1, -1])];
  const hex = reference[2] === 'x' || reference[2] === 'X';
  /** @type {number} */
  const point = apply(parseNumber, undefined, [apply(sliceText, reference, [hex ? 3 : 2, -1]), hex ? 16 : 10]);
  if (point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return '\ufffd';
  /** @type {number | undefined} */ const legacy = apply(getEntry, C1_REPLACEMENTS, [point]);
  return apply(fromCodePoint, undefined, [legacy ?? point]);
}

/**
 * `value` with each character reference decoded; text between references is kept as it is. A reference starts with
 * '&', so every match moves the search on and the work is bounded by the length of `value`.
 * @param {string} value
 */
export function decode(value) {
  if (typeof value !== 'string') throw apply(SavedTypeError, undefined, ['decode reads only a string']);
  let text = '', from = 0;
  REFERENCES.lastIndex = 0;
  for (let match = apply(exec, REFERENCES, [value]); match !== null; match = apply(exec, REFERENCES, [value])) {
    /** @type {string} */ const reference = match[0];
    /** @type {number} */ const at = match.index;
    text += apply(sliceText, value, [from, at]) + decoded(reference);
    from = at + reference.length;
  }
  return from === 0 ? value : text + apply(sliceText, value, [from]);
}
