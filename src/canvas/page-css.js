// A drawn page's stylesheet (page-render.js): the /live look scoped to one page element, BarkUI colours, and the
// switch between a section's compact and wide frames by page text width. No stored value is ever part of it.
import { SITE_BREAKPOINT } from '../geometry/breakpoints.js';
import { EMPTY_BOX_STYLE } from './empty-page.js';
import { failedAltCss, UNSHOWN } from './figure.js';
import { DIVIDER_STYLE } from './grid.js';
import { ARTICLE_WORDS, FIT_WORDS, PAPER } from './prose.js';
import { readerType, TYPE_TOKENS } from './reader-type.js';
import { columnLimit, narrowCss } from './narrow-page.js';
import { lineCss } from './text-line.js';

export { SITE_BREAKPOINT };

// Keep the host brand unless this section is actually presented as an article.
/** @param {string} scope */
export const actionCss = scope => `${scope} a[data-slot=agility-action] {
  padding: var(--agility-unit) calc(var(--agility-unit) * 2);
  background: var(--ui-primary);
  color: var(--ui-primary-foreground);
}
${scope} [data-article] a[data-slot=agility-action] {
  background: var(--ui-foreground);
  color: var(--ui-background);
}`;

// A reader block already leaves one gap below it. Add one on each side of a quote on every reader page, article or
// not; an article's stacked quotes share the extra gap. The editor supplies its own padding.
// `+` finds the quote before it in the page's code. Where that one isn't above it, quoteAir keeps the gap.
/** @param {string} scope */
export function quoteAirCss(scope) {
  const quote = '[data-slot=agility-block]:has(> blockquote)';
  return `${scope} ${quote} { padding-block: var(--agility-gap-m); }
${scope} [data-article] ${quote} + ${quote} { padding-block-start: var(--quote-air, 0); }`;
}

/** A reader for one frame, asked for each block's grid lines in the page's order. It says what the block's rule adds so
 * a quote keeps its air: where the block before it in the code isn't above it, and where anything stands beside it, so
 * two quotes in a row start level. '' for a block in a plain stack.
 * @param {Record<string, { area?: number[] }>} places */
export function quoteAir(places) {
  const areas = Object.values(places).map((place) => place?.area ?? []);
  let end = 0, left = 0, right = Infinity;
  return (/** @type {number} */ r0, /** @type {number} */ c0, /** @type {number} */ r1, /** @type {number} */ c1) => {
    const under = r0 >= end && c0 < right && left < c1;
    [end, left, right] = [r1, c0, c1];
    const beside = areas.some(([top, from, bottom, to]) => top < r1 && r0 < bottom && (to <= c0 || c1 <= from));
    return under && !beside ? '' : ';--quote-air:var(--agility-gap-m)';
  };
}

export { lineCss, narrowCss };

/** The page element every site rule is scoped to. */
export const PAGE = '[data-agility-page]';
// The /live look (scripts/lib/dev-live-page.mjs), scoped to a site page: BarkUI colours, no colour values.
export const SITE_CSS = `${readerType(PAGE)}
${PAGE} {
  ${TYPE_TOKENS}
  font-family: var(--ui-font-sans, system-ui, sans-serif);
  line-height: 1.5;
  --agility-unit: min(1.25vw, var(--ui-spacing, 0.25rem));
  --agility-gap-s: calc(var(--agility-unit) * 2);
  --agility-gap-m: calc(var(--agility-unit) * 4);
  --agility-gap-l: calc(var(--agility-unit) * 6);
  padding: calc(var(--agility-unit) * 3) min(2.5vw, var(--agility-unit) * 3);
}
${PAGE}:not(:has(> [data-article])) { --agility-type-body: 1rem; }
${PAGE} > [data-section]:not([data-article]) {
  --agility-type-body: 1rem;
  font-size: var(--agility-type-body);
}
${PAGE}:has(> [data-article]) {
  background: ${PAPER};
  padding-block-start: clamp(2rem, 5vw, 5rem);
}
${PAGE} footer > small { font-size: 0.8125rem; }
${PAGE} :is(figure, blockquote) { margin-inline: 0; }
${PAGE} [data-live-empty] { padding: var(--agility-gap-s); overflow-wrap: anywhere; }
${PAGE} [data-live-empty] > div { ${EMPTY_BOX_STYLE} }
${PAGE} [data-live-empty] :is(h1, p) { margin: 0; }
${PAGE} [data-slot=agility-canvas] {
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(var(--agility-cols), minmax(0, 1fr));
  grid-auto-rows: auto;
  align-items: start;
  column-gap: min(var(--agility-gap, var(--agility-gap-m)), 100% / var(--agility-cols));
  padding: var(--agility-gap-s);
  --pad: calc(var(--agility-unit) * 3);
  ${FIT_WORDS}
}
${PAGE} [data-article] { ${ARTICLE_WORDS} }
${PAGE} [data-slot=agility-block] {
  min-width: 0;
  padding-inline: var(--pad);
  overflow-wrap: anywhere;
}
${lineCss(PAGE)}
${PAGE} [data-slot=agility-block]:has(> :first-child:is(hr, :not(:empty))) {
  margin-block-end: var(--agility-gap, var(--agility-gap-m));
}
${PAGE} [data-slot=agility-block] > :first-child { margin-block: 0; }
${PAGE} [data-article] figcaption { padding-top: var(--agility-gap-s); font: var(--cap); color: var(--ink); }
${PAGE} [data-slot=agility-eyebrow] { color: inherit !important; }
${PAGE} a:is([data-slot=agility-link], [data-slot=agility-action]) {
  display: block; width: fit-content; max-width: 100%;
}
${PAGE} a[data-slot=agility-link] { color: var(--ui-foreground); text-decoration: underline; }
${PAGE} hr { ${DIVIDER_STYLE} }
${quoteAirCss(PAGE)}
${actionCss(PAGE)}
/* A picture that fails takes its alt line's height and says so in words, not the browser's broken icon. */
${PAGE} [data-slot=agility-block] img {
  display: block; max-width: 100%; height: auto; position: relative; line-height: 6rem;
}
${PAGE} [role=img] { display: grid; place-items: center; aspect-ratio: 2; border: 1px dashed; }
${PAGE} [data-slot=agility-block] img::after {
  content: '${UNSHOWN}' '\\A' attr(alt) / '';
  position: absolute; inset: 0; display: grid; place-content: center; overflow: hidden; white-space: pre-line;
  line-height: 1.5;
  box-sizing: border-box; padding: var(--agility-unit); border: 1px dashed; text-align: center;
  background: var(--ui-background); color: var(--ui-foreground);
}
${failedAltCss(PAGE + ' [data-slot=agility-block]')}
/* Empty alt has no line to hold the failure message. Let the message size the row above the caption. */
${PAGE} [data-slot=agility-block] img[alt=""]::after { position: static; }
@media print {
  ${PAGE} a[data-slot=agility-action] {
    background: none !important; color: var(--ui-foreground) !important; outline: 1px solid; outline-offset: -1px;
  }
  ${PAGE} a[data-print]::after { content: ' (' attr(data-print) ')'; }
}`;

/** What a column limit (geometry/column-limit.js) adds to the two queries: Compact goes on up to it.
 * The published sheet escapes a `<`, so the number comes first. @param {number} limit in rem, 0 for none */
const upTo = (limit) => ({ less: limit ? ` or (${limit}rem > width)` : '',
  more: limit ? ` and (width >= ${limit}rem)` : '', px: Math.max(SITE_BREAKPOINT.px, limit * 16) });

/** A section's compact rules below the breakpoint, its wide rules at and above it.
 * @param {string} compact @param {string} wide @param {import('../model/types.js').Section} [section] */
export const byText = (compact, wide, section = undefined) => {
  const { less, more, px } = upTo(columnLimit(section));
  return [`${PAGE} { container-type: inline-size; container-name: agility-page; }`,
    `@container agility-page (${SITE_BREAKPOINT.em}em > width)${less} {\n${compact}\n}`,
    `@container agility-page (width >= ${SITE_BREAKPOINT.em}em)${more} {\n${wide}\n}`,
    '@supports not (container-type: inline-size) {',
    `@media not all and (min-width: ${px}px) {\n${compact}\n}`,
    `@media (min-width: ${px}px) {\n${wide}\n}`, '}'].join('\n');
};

/**
 * The frames by the page's own text, for /live and the pages beside it (scripts/lib/dev-live-page.mjs, live-page.mjs):
 * Wide from 48em of body, 768 px at 16 px text, as the canvas's frameAt. A container query's em is the body's text; a
 * media query's never sees a page style. The queries name the body (page), so the section's word-fit container
 * (prose.js) can't answer them for its blocks. A browser without container queries keeps the 768 px media rules, so
 * its readers still get a layout.
 * @param {string} compact @param {string} wide the two frames' rules @param {number} [limit]
 */
export const framesByText = (compact, wide, limit = 0) => {
  const { less, more, px } = upTo(limit);
  return ['body { container-type: inline-size; container-name: page; }',
    `@container page (width < ${SITE_BREAKPOINT.em}em)${less} {\n${compact}\n}`,
    `@container page (width >= ${SITE_BREAKPOINT.em}em)${more} {\n${wide}\n}`,
    '@supports not (container-type: inline-size) {',
    `@media not all and (min-width: ${px}px) {\n${compact}\n}`,
    `@media (min-width: ${px}px) {\n${wide}\n}`, '}'].join('\n');
};
