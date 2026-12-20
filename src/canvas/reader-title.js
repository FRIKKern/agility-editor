// At the existing 50.5ch cap some Linux bold faces need a little tighter setting to
// avoid a one-word last line. Match the painted zero advance in em. Liberation Sans
// shares its zero with Arial and Helvetica, so require its cap height as well.
// The CSS fallback leaves spacing alone. The cap always comes from reader-type.js.
const spacing = '--agility-title-space: if('
  + 'style(abs(1ch - 0.6958em) < 0.001em): -0.013em; ' // DejaVu Sans
  + 'style(abs(1ch - 0.55615em) < 0.001em) and style(abs(1cap - 0.688em) < 0.005em): -0.027em; '
  + 'style(abs(1ch - 0.5em) < 0.001em) and style(abs(1cap - 0.655em) < 0.005em): -0.027em; ' // Liberation Serif
  + 'style(abs(1ch - 0.572em) < 0.001em): -0.037em; ' // Noto Sans
  + 'style(abs(1ch - 0.559em) < 0.001em): -0.053em; ' // Noto Serif
  + 'else: 0em); letter-spacing: var(--agility-title-space); word-spacing: calc(1.5 * var(--agility-title-space)); ';

// Printable ASCII, thousandths of a ch. For each Linux face at 16 and 32 px, weights
// 600 and 700, subtract the worst following-pair kerning and the spacing above from
// each advance (2.5 times the adjustment for a space). Take the minimum and round down.
// Group DejaVu and Liberation separately from Noto to keep each window conservative
// without combining the narrowest letters from unrelated families.
const dejavuAndLiberation = new Uint16Array([
  365, 550, 730, 946, 946, 1421, 1234, 379, 550, 550, 651, 1001, 446, 366, 446, 451,
  946, 835, 946, 946, 946, 946, 946, 946, 946, 946, 550, 550, 1001, 1001, 1001, 815,
  1418, 956, 998, 1036, 1069, 963, 732, 1129, 1184, 451, 516, 970, 659, 1411, 1184, 1151,
  770, 1203, 1009, 951, 743, 1104, 908, 1449, 972, 784, 998, 550, 451, 550, 1001, 699,
  550, 906, 1010, 833, 1010, 833, 520, 946, 1004, 451, 451, 898, 451, 1478, 1004, 946,
  1010, 1010, 478, 724, 550, 1004, 800, 1217, 908, 786, 817, 651, 386, 651, 986,
]);
const noto = new Uint16Array([
  228, 435, 638, 905, 905, 1510, 1141, 277, 527, 527, 588, 905, 234, 428, 234, 420,
  905, 905, 905, 905, 905, 905, 905, 905, 905, 905, 433, 433, 905, 905, 905, 769,
  1499, 1019, 1035, 1013, 1159, 914, 790, 1201, 1272, 615, 513, 1061, 783, 1583, 1314, 1256,
  805, 1256, 1089, 898, 807, 1205, 957, 1538, 1066, 921, 930, 513, 420, 513, 905, 653,
  502, 905, 940, 833, 1041, 819, 540, 871, 1026, 468, 468, 1007, 468, 1597, 1026, 876,
  933, 1041, 554, 670, 629, 1083, 860, 1311, 910, 779, 788, 624, 898, 624, 905,
]);
const apply = Reflect.apply, codeAt = String.prototype.charCodeAt;
const glyph = (text, i) => apply(codeAt, text, [i]) - 32;

// Only normal reading columns with at least 3ch spare in EVERY 81-character window.
// Anything outside the measured alphabet or with collapsed spaces keeps its default.
/** @param {unknown} text @param {number} windowSize @param {number} column */
export function titleSpacing(text, windowSize, column) {
  if (typeof text !== 'string') return '';
  let first = 0, second = 0;
  const floor = (column + 3) * 1000;
  for (let i = 0; i < text.length; i++) {
    const code = glyph(text, i);
    if (code < 0 || code >= noto.length || (!code && text[i - 1] === ' ')) return '';
    first += dejavuAndLiberation[code];
    second += noto[code];
    if (i >= windowSize) {
      const old = glyph(text, i - windowSize);
      first -= dejavuAndLiberation[old];
      second -= noto[old];
    }
    if (i + 1 >= windowSize && (first < floor || second < floor)) return '';
  }
  return spacing;
}
