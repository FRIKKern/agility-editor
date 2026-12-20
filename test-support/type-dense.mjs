// Measure complete graphemes in font units, testing every possible start. Use a deterministic fallback
// stack and count a joined emoji once, using its first glyph. Normalize combining sequences to NFC.
// No browser shaping, bidi, hyphenation or installed-font discovery. CI exercises the actual readers.
import { equal, ok } from 'node:assert/strict';
import { measuredStyle } from '../src/canvas/reader-type.js';
import { length } from './type-proof.mjs';
import { unicodeTexts } from './type-samples.mjs';

const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
const thin = 'il'.repeat(160), wide = 'W'.repeat(90);
// Include the Linux floor, all zero-advance regressions and the longest Unicode witnesses for
// each face. The standalone proof additionally measures all 6,040 cases from type-samples.
export const floor = [...'JĴ⁁ⱼ𝖩˙H˝‿⁀⁔꙾꜠꜡꭛    ‒⍷ⅇß', 'i\u0301', 'i\u0301l', 'a\u0308', 'ˡⁱ']
  .map(c => c.repeat(c === 'ˡⁱ' || c === 'i\u0301l' ? 41 : 82));
export const dense = [
  thin, wide + thin + wide, 'i\u0301'.repeat(160), '1i'.repeat(160), ',^'.repeat(80),
  'ß'.repeat(41), 'ß'.repeat(160), 'Straßenfest in Berlin – Musik und Straßenkunst auf der Hauptstraße am 12. August',
  'x' + '\u200a'.repeat(160) + 'x', '\u200a'.repeat(82), 'G\u2009'.repeat(80) + 'G', 'p '.repeat(80) + 'p',
  'v\u200b\u200c\u200d.'.repeat(80), 'v\ufeff.'.repeat(80),
];

function sample(text, style) {
  const eye = style === 'eyebrow';
  const css = measuredStyle(text, '', eye ? 'eyebrow' : 'plain', style);
  const painted = (eye ? text.toUpperCase() : text).normalize('NFC');
  const chars = Array.from(segmenter.segment(painted), ({ segment }) => String.fromCodePoint(segment.codePointAt(0)))
    .filter(c => !/[\u200b-\u200d\ufeff]/u.test(c));
  ok(chars.length > 80 && css.includes('max-inline-size:'), text);
  return { chars, css };
}

// Sliding sum of advances and interior kern pairs. Leading and trailing collapsible spaces are not painted.
function longest({ chars, css }, primary, eye, stack) {
  const cap = length(css, primary, eye) / primary.em;
  let previous, start = 0, max = 0, width = 0;
  const widths = [], joins = [];
  for (const [i, c] of chars.entries()) {
    const font = primary.has(c) ? primary : stack.find(f => f.has(c));
    ok(font, 'unmapped ' + c);
    const advance = font.width(c) / font.em + (eye ? 0.08 : 0);
    const kern = previous === font ? font.kern(chars[i - 1], c) / font.em : 0;
    previous = font;
    widths.push(advance);
    joins.push(kern);
    width += advance + kern;
    while (start <= i && (width > cap + 1e-10 || chars[start] === ' ')) {
      width -= widths[start++];
      if (start <= i) width -= joins[start];
    }
    if (c !== ' ') max = Math.max(max, i + 1 - start);
  }
  ok(max > 0);
  return max;
}

const cache = new Map();
export function sweep({ name, style, font }, files, stack, full = false) {
  const eye = style === 'eyebrow';
  const key = style + full;
  if (!cache.has(key)) {
    if (full) equal(unicodeTexts.length, 6040);
    const groups = [full ? [...unicodeTexts, ...floor] : floor, dense.filter(text => eye || text.length > 80)];
    cache.set(key, groups.map(group => group.map(text => sample(text, style))));
  }
  const family = /^(DejaVu|Liberation|Noto)/.test(name) ? 'Noto Sans' : 'Helvetica';
  const substitute = files.find(row => row.name === family && row.style === style).font;
  return cache.get(key).map(group => {
    let max = 0, worst = '';
    for (const run of group) {
      const fallback = run.css.includes('font-family: Noto Sans, Helvetica, sans-serif;');
      const n = longest(run, fallback ? substitute : font, eye, stack);
      if (n > max) { max = n; worst = run.chars.slice(0, 5).join(''); }
    }
    return { max, worst };
  });
}
