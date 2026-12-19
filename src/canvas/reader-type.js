// The neutral skin's editorial scale. These sizes belong to page content, independently of the
// controls around the canvas. The same values are the defaults for a canvas embedded without a page skin.
export const NEUTRAL_TYPE = Object.freeze({
  body: '1rem',
  h1: 'clamp(2rem, 1.75rem + 1vw, 2.5rem)',
  h2: 'clamp(1.5rem, 1.375rem + 0.625vw, 1.875rem)',
  h3: 'clamp(1.25rem, 1.125rem + 0.5vw, 1.5rem)',
  h4: '1.125rem',
});

export const TYPE_TOKENS = Object.entries(NEUTRAL_TYPE)
  .map(([name, size]) => `--agility-type-${name}: ${size};`).join('\n  ');

// A zero is wider than most letters. Use a normal reading column, then reduce it for dense runs of
// slim glyphs. Measure the narrowest 80-character window, since the average can hide a long narrow run.
// Advances are conservative estimates in hundredths of a zero for the reader fonts. Chrome checks the
// actual rendered lines. No script, inserted line breaks or duplicate text in the published document.
const COLUMN = 51;
const apply = Reflect.apply, contains = String.prototype.includes, floor = Math.floor, Widths = Uint8Array;
const among = (group, char) => apply(contains, group, [char]);
const advance = (char) => {
  if (char === ' ') return 40;
  if (among('ftr()[]"-', char)) return 50;
  if (among('cszJ', char)) return 72;
  if (among('mwMW0123456789', char)) return 100;
  if (among('abdeghknopquvxyABCDEFGHKLNOPQRSTUVXYZæøåÆØÅ', char)) return 92;
  // Use the slim-letter allowance for unfamiliar glyphs too. Accented i can be as narrow as plain i.
  return 32;
};

/** Only constant styles and a numeric width reach the attribute. @param {unknown} words @param {string} [style] */
export function measuredStyle(words, style = '') {
  if (typeof words === 'string' && words.length > 80) {
    const widths = new Widths(80);
    let total = 0, narrowest = COLUMN * 100, count = 0, space = false;
    for (let i = 0; i < words.length; i++) {
      const char = words[i];
      if (char >= '\udc00' && char <= '\udfff') continue;
      const blank = among(' \t\n\r\f', char);
      if (blank && space) continue;
      space = blank;
      const at = count++ % 80;
      total -= widths[at];
      widths[at] = advance(blank ? ' ' : char);
      total += widths[at];
      if (count >= 80 && total < narrowest) narrowest = total;
    }
    if (count > 80) {
      style += (style ? ' ' : '') + `max-inline-size: ${floor(narrowest / 100)}ch;`;
    }
  }
  return style;
}

/** @param {unknown} words @param {string} [style] */
export function measureStyle(words, style = '') {
  const css = measuredStyle(words, style);
  return css ? ` style="${css}"` : '';
}

/** @param {HTMLElement} node @param {string} words @param {string} [style] */
export function measureNode(node, words, style = '') {
  const css = measuredStyle(words, style);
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
