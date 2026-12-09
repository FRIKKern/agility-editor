// The character references the mail grammar (mail-markup.js) reads in attribute values and text, and how each decodes.
const NAMED_REFERENCES = {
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
};
// Legacy Windows-1252 remapping for numeric character references.
const C1_REPLACEMENTS = new Map([
  [0x80, 0x20ac], [0x82, 0x201a], [0x83, 0x0192], [0x84, 0x201e], [0x85, 0x2026], [0x86, 0x2020],
  [0x87, 0x2021], [0x88, 0x02c6], [0x89, 0x2030], [0x8a, 0x0160], [0x8b, 0x2039], [0x8c, 0x0152],
  [0x8e, 0x017d], [0x91, 0x2018], [0x92, 0x2019], [0x93, 0x201c], [0x94, 0x201d], [0x95, 0x2022],
  [0x96, 0x2013], [0x97, 0x2014], [0x98, 0x02dc], [0x99, 0x2122], [0x9a, 0x0161], [0x9b, 0x203a],
  [0x9c, 0x0153], [0x9e, 0x017e], [0x9f, 0x0178],
]);
export const ATTRIBUTE_REFERENCE = `&(?:#[0-9]+|#[xX][0-9a-fA-F]+|${Object.keys(NAMED_REFERENCES).join('|')});`;
const REFERENCES = new RegExp(ATTRIBUTE_REFERENCE, 'g');

/** @param {string} value */
export const decode = (value) => value.replace(REFERENCES, (reference) => {
  if (reference[1] !== '#') return NAMED_REFERENCES[reference.slice(1, -1)];
  const hex = reference[2] === 'x' || reference[2] === 'X';
  const point = Number.parseInt(reference.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
  if (point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return '\ufffd';
  return String.fromCodePoint(C1_REPLACEMENTS.get(point) ?? point);
});
