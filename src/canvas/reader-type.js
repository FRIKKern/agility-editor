// The neutral skin's editorial scale. These sizes belong to page content, independently of the
// controls around the canvas. The preview supplies 1% of its drawn width, including when it is
// capped by the editor. Published pages use the width of the browser.
export const NEUTRAL_TYPE = Object.freeze({
  body: '1rem',
  h1: 'clamp(2rem, 1.75rem + var(--agility-vw, 1vw), 2.5rem)',
  h2: 'clamp(1.5rem, 1.375rem + 0.625 * var(--agility-vw, 1vw), 1.875rem)',
  h3: 'clamp(1.25rem, 1.125rem + 0.5 * var(--agility-vw, 1vw), 1.5rem)',
  h4: '1.125rem',
});

export const TYPE_TOKENS = Object.entries(NEUTRAL_TYPE)
  .map(([name, size]) => `--agility-type-${name}: ${size};`).join('\n  ');

// A zero is wider than most letters. Use a normal reading column, then reduce it for dense runs of
// slim glyphs. Measure the narrowest 80-character window, since the average can hide a long narrow run.
// Advances are conservative estimates in hundredths of a zero for the reader fonts. Chrome checks the
// actual rendered lines. No script, inserted line breaks or duplicate text in the published document.
const COLUMN = 51, LIMIT = 80;
/** @param {unknown} words @returns {words is string} */
export const needsMeasure = (words) => typeof words === 'string' && words.length > LIMIT;
const apply = Reflect.apply, contains = String.prototype.includes, floor = Math.floor, Widths = Uint8Array;
const among = (group, char) => apply(contains, group, [char]);
const advance = (char) => {
  if (char === ' ') return 40;
  if (char === 'f') return 44;
  if (among('tr()[]"-', char)) return 50;
  if (among('cszJ', char)) return 72;
  // Proportional numerals can be narrower than zero, particularly the digit one.
  if (char === '1') return 62;
  if (among('23456789', char)) return 85;
  if (among('mwMW0', char)) return 100;
  if (among('abdeghknopquvxyABCDEFGHKLNOPQRSTUVXYZæøåÆØÅ', char)) return 92;
  // Use the slim-letter allowance for unfamiliar glyphs too. Accented i can be as narrow as plain i.
  return 32;
};

// A strong child uses heavier letters than its parent's ch. A padded border box spends about
// two characters on its inset. Keep the narrow correction intact even for those boxes.
/** @typedef {'plain' | 'strong' | 'padded' | 'bold' | 'cell' | 'cell-bold'} Run */
/** @param {number} width @param {Run} run @returns {string} */
function column(width, run) {
  // A standalone heading or action is itself the grid cell. Its border and padding surround the text.
  if (run === 'cell' || run === 'cell-bold') {
    const measure = column(width, run === 'cell-bold' ? 'bold' : 'plain');
    return `calc(${measure} + 2 * var(--live-cell-padding) + 2px)`;
  }
  if (width < COLUMN) return width + 'ch';
  if (run === 'strong') return COLUMN + 5 + 'ch';
  if (run === 'padded') return COLUMN + 2 + 'ch';
  // A bold zero can be as little as .55em in sans-serif faces.
  if (run === 'bold') return `clamp(${COLUMN}ch, 30em, ${COLUMN + 3}ch)`;
  return COLUMN + 'ch';
}

// The same size also constrains generated alt text without narrowing a successfully loaded image.
/** @param {unknown} words @param {Run} [run] */
export function measureWidth(words, run = 'plain') {
  if (!needsMeasure(words)) return '';
  const widths = new Widths(LIMIT);
  let total = 0, narrowest = COLUMN * 100, count = 0, space = false;
  for (let i = 0; i < words.length; i++) {
    const char = words[i];
    if (char >= '\udc00' && char <= '\udfff') continue;
    const blank = among(' \t\n\r\f', char);
    if (blank && space) continue;
    space = blank;
    const at = count++ % LIMIT;
    total -= widths[at];
    widths[at] = advance(blank ? ' ' : char);
    total += widths[at];
    if (count >= LIMIT && total < narrowest) narrowest = total;
  }
  return count > LIMIT ? column(floor(narrowest / 100), run) : '';
}

/** @param {unknown} words @param {string} [style] @param {Run} [run] */
export function measuredStyle(words, style = '', run = 'plain') {
  const size = measureWidth(words, run);
  if (size) style += (style ? ' ' : '') + `max-inline-size: ${size}; overflow-wrap: anywhere;`;
  return style;
}

/** @param {unknown} words @param {string} [style] @param {Run} [run] */
export function measureStyle(words, style = '', run = 'plain') {
  const css = measuredStyle(words, style, run);
  return css ? ` style="${css}"` : '';
}

/** @param {HTMLElement} node @param {string} words @param {string} [style] @param {Run} [run] */
export function measureNode(node, words, style = '', run = 'plain') {
  const css = measuredStyle(words, style, run);
  if (css) node.setAttribute('style', css);
}

/** @param {string} scope */
export const readerType = (scope) => `${scope} { font-size: var(--agility-type-body); }
${scope} [data-live-empty] h1 { font-size: var(--agility-type-h1); }
${scope} [data-live-empty] h2 { font-size: var(--agility-type-h2); }
/* With browser zoom on top of enlarged text, leave space for words inside the page, grid and card.
   Only the reader's spacing and list indents contract. The text stays enlarged. */
@media (10em > width) {
  ${scope} { --ui-spacing: 1.25vw; }
  ${scope} :is(ul, ol) { padding-inline-start: 1em; }
}`;
