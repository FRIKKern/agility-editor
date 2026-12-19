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

// The neutral sans has narrow letters (i and l) near 0.2em. Leave room for rounding below 80 of them.
// Keep the measure on the words. Narrowing a grid cell instead would also narrow its images and actions.
/** @param {string} scope */
export const readerMeasure = (scope) => `${scope} :is(p, li, figcaption) { max-inline-size: 15em; }`;

/** @param {string} scope */
export const readerType = (scope) => `${scope} { font-size: var(--agility-type-body); }
${readerMeasure(scope)}
${scope} [data-live-empty] h1 { font-size: var(--agility-type-h1); }
${scope} [data-live-empty] h2 { font-size: var(--agility-type-h2); }
/* With browser zoom on top of enlarged text, leave space for words inside the page, grid and card.
   Only the reader's spacing and list indents contract. The text stays enlarged. */
@media (10em > width) {
  ${scope} { --ui-spacing: 1.25vw; }
  ${scope} :is(ul, ol) { padding-inline-start: 1em; }
}`;
