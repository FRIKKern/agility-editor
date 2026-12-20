const alphabet = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32))
  .concat(['\u2009', '\u200a', '\u202f']);
export const pairs = alphabet.flatMap((a) => alphabet.map((b) => a + b));
// Supplement the exhaustive ASCII matrix with a deterministic sample across scripts,
// modifier letters, phonetics, punctuation, superscripts, subscripts and astral letters.
export const modifiers = 'ˡⁱ'.repeat(41);
const unicode = new Set(['ˡⁱ', 'ˡ', 'ⁱ', '˝', 'ˡ˝', 'i\u0301', 'i\u0301l', 'a\u0308',
  '👩‍💻', '🇳🇴', '\u1680', 'あ', '𝄞', '한', '⽊', 'क', '𐐀']);
for (const [from, to] of [[0xa0, 0x2ff], [0x370, 0x52f], [0x1d00, 0x1fff], [0x2000, 0x218f],
  [0x2190, 0x2bff], [0x2c60, 0x2c7f], [0xa640, 0xa69f], [0xa720, 0xa7ff], [0xab30, 0xab6f],
  [0xfb00, 0xfb06], [0x1d400, 0x1d7ff]]) {
  for (let i = from; i <= to; i++) {
    const glyph = String.fromCodePoint(i);
    if (/[\p{L}\p{N}\p{P}\p{S}\p{Zs}]/u.test(glyph)) unicode.add(glyph);
  }
}
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
export const repetitions = 160;
export const unicodeTexts = [...unicode].map((sample) => sample.repeat(82 / [...segmenter.segment(sample)].length));

// CI run 50585861807 painted all 82 repetitions on one line for these zero-advance tone marks.
// Exclude only those synthetic runs from the browser sweep. Keep the full font-file input above.
export const ZERO_ADVANCE_TONE_MARKS = Object.freeze(['\uA720', '\uA721']);
const excluded = new Set(ZERO_ADVANCE_TONE_MARKS.map(mark => mark.repeat(82)));
export const browserTexts = unicodeTexts.filter(text => !excluded.has(text));
