import { failedAltCss, figureCropStyle, UNSHOWN } from '../../src/canvas/figure.js';
import {
  DIVIDER_STYLE, EMPTY_BOX_STYLE, articleAttribute, effectiveFrame, frameAt, resolvePlaces,
  sectionPadding, tokenVar,
} from '../../src/canvas/grid.js';
import { actionCss, lineCss, quoteAirCss, rowAir } from '../../src/canvas/page-css.js';
import { PageIds, blockHtml, headingLevel, pageTitle } from '../../src/canvas/page-render.js';
import { ARTICLE_WORDS, FIT_WORDS, PAPER } from '../../src/canvas/prose.js';
import { measureStyle, readerType, TYPE_TOKENS } from '../../src/canvas/reader-type.js';
import { proofFindings } from '../../src/core/proof-findings.js';
import { boundField, readerGap } from '../../src/model/bound-display.js';
import { uniqueAnchors } from '../../src/model/heading-anchor.js';
import {
  EMPTY_READER_COPY, headingAdvice, headingGapWarning, liveReaderBlock, readerSectionTitle,
} from '../../src/model/reader-words.js';
import { assetDocument, escapeHtml } from './barkui-serve.mjs';
import { columnLimit, framesByText, narrowCss } from './live-page.mjs';

export const BREAKPOINT = 768;

// The published grid keeps its lines. Margins space the blocks while empty tracks collapse.
export const LIVE_CSS = `
:root[data-skin="neutral"] { ${TYPE_TOKENS} }
:root[data-skin="neutral"]:not(:has([data-article])) { --agility-type-body: 1rem; }
:root[data-skin="neutral"] main[data-live] > [data-section]:not([data-article]) {
  --agility-type-body: 1rem;
  font-size: var(--agility-type-body);
}
:is(html, body):has([data-article]) { background: ${PAPER}; }
body { font-size: var(--agility-type-body); }
${readerType('main[data-live]')}
main[data-live] {
  --agility-unit: min(1.25vw, var(--ui-spacing, 0.25rem));
  --agility-gap-s: calc(var(--agility-unit) * 2);
  --agility-gap-m: calc(var(--agility-unit) * 4);
  --agility-gap-l: calc(var(--agility-unit) * 6);
  padding: calc(var(--agility-unit) * 3);
}
main[data-live]:has(> [data-article]) {
  background: ${PAPER};
  padding-block-start: clamp(2rem, 5vw, 5rem);
}
main[data-live] [data-live-empty] {
  padding: var(--agility-gap-s);
  overflow-wrap: anywhere;
}
main[data-live] [data-live-empty] > div { ${EMPTY_BOX_STYLE} }
main[data-live] [data-live-empty] :is(h1, p) { margin: 0; }
main[data-live] [data-slot=agility-canvas] {
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(var(--agility-cols), minmax(0, 1fr));
  grid-auto-rows: auto;
  align-items: start;
  /* Text enlarged by a page style isn't counted by the breakpoint: the gaps then never outgrow the canvas. */
  column-gap: min(var(--agility-gap, var(--agility-gap-m)), 100% / var(--agility-cols));
  padding: var(--agility-gap-s);
  --pad: calc(var(--agility-unit) * 3);
  ${FIT_WORDS}
}
main[data-live] [data-article] { ${ARTICLE_WORDS} }
main[data-live] [data-slot=agility-block] {
  min-width: 0;
  padding-inline: var(--pad);
  overflow-wrap: anywhere;
}
${lineCss('main[data-live]')}
main[data-live] [data-slot=agility-block]:has(> :first-child:is(hr, :not(:empty))) {
  margin-block-end: var(--agility-gap, var(--agility-gap-m));
}
main[data-live] [data-slot=agility-block] > :first-child { margin-block: 0; }
main[data-live] [data-article] figcaption { padding-top: var(--agility-gap-s); font: var(--cap); color: var(--ink); }
main[data-live] [data-slot=agility-eyebrow] { color: inherit !important; }
main[data-live] a:is([data-slot=agility-link], [data-slot=agility-action]) {
  display: block;
  width: fit-content;
  max-width: 100%;
}
main[data-live] a[data-slot=agility-link] { color: var(--ui-foreground); text-decoration: underline; }
main[data-live] hr { ${DIVIDER_STYLE} }
${quoteAirCss('main[data-live]')}
${actionCss('main[data-live]')}
main[data-live] [data-slot=agility-block] img { display: block; max-width: 100%; height: auto; }
main[data-live] [data-slot=agility-block] figure > div[role=img] {
  display: grid; place-items: center; aspect-ratio: 2; border: 1px dashed;
}
/* A picture that doesn't load says so in a refused one's words, not with the browser's broken icon. An image draws
   its ::after only when it can't load, over its own box, so nothing moves; the alt text is still its name. */
main[data-live] [data-slot=agility-block] img { position: relative; }
/* A picture that fails takes the height of its alt line, so a tall line leaves room for the words at every width.
   A loaded picture has no line: it keeps its size. */
main[data-live] [data-slot=agility-block] img { line-height: 6rem; }
main[data-live] [data-slot=agility-block] img::after {
  content: '${UNSHOWN}' '\\A' attr(alt) / '';
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  overflow: hidden;
  white-space: pre-line;
  line-height: 1.5;
  box-sizing: border-box;
  padding: var(--agility-unit);
  border: 1px dashed;
  text-align: center;
  background: var(--ui-background);
  color: var(--ui-foreground);
}
${failedAltCss('main[data-live] [data-slot=agility-block]')}
/* Empty alt has no line to hold the failure message. Let the message size the row above the caption. */
main[data-live] [data-slot=agility-block] img[alt=""]::after { position: static; }
/* On paper the page is light and a button's fill is left out, so its words take the text colour and an outline.
   A link prints where it goes after its words. */
@media print {
  :root[data-color-scheme] { color-scheme: light; }
  main[data-live] :is(a[data-slot=agility-action], [data-slot=agility-form-submit]) {
    background: none !important; color: var(--ui-foreground) !important; outline: 1px solid; outline-offset: -1px;
  }
  main[data-live] a[data-print]::after { content: ' (' attr(data-print) ')'; }
}
`;

export const liveSurface = (content) => `<main data-live>${content}</main>`;

/**
 * Explain a measured heading skip when an omitted heading could have supplied the first missing level, and a page
 * whose headings readers all miss.
 * @param {{ section: import('../../src/model/types.js').Section,
 *   fields?: import('../../src/model/bound-display.js').FieldTitles, values?: object }} draft
 * @param {{ id: string, kind: string, level?: number }[]} measured @param {boolean} explainSkips
 */
export function readerProofNotes({ section, fields, values }, measured, explainSkips) {
  const levels = new Map(measured.filter(({ kind }) => kind === 'heading').map(({ id, level }) => [id, level]));
  const { shown, content, empty } = liveParts(section, fields, values);
  // Only the renderer writes tags. Words from the page are escaped.
  const hasH1 = empty.includes('</h1>') || content.some(html => html.includes('</h1>'));
  const headingWarnings = [];
  let first, advice = '';
  let omitted = 0, videoOmitted = 0, previous = 0, missing = '';
  for (const [i, block] of section.blocks.entries()) {
    if (!shown[i]) {
      omitted++;
      const level = headingLevel(block);
      if (level) first ??= block;
      if (!hasH1 && level === 1) advice ||= headingAdvice(boundField(block), fields, values);
      if (block.type === 'video') videoOmitted++;
      else if (explainSkips && !missing && level === previous + 1
        && readerGap(block, values, fields).message) {
        missing = boundField(block);
      }
    } else if (levels.has(block.id)) {
      const level = levels.get(block.id);
      if (missing && level > previous + 1 && (previous || !advice)) {
        const jump = previous ? `jump from level ${previous} to level ${level}` : `start at level ${level}`;
        headingWarnings.push(headingGapWarning(missing, fields, jump));
      }
      previous = level;
      missing = '';
    }
  }
  if (!hasH1 && first && !content.some(html => /<\/h[2-6]>/.test(html)))
    advice ||= headingAdvice(boundField(first), fields, values, !empty);
  if (advice) headingWarnings.unshift(advice);
  return { omitted, videoOmitted, headingWarnings };
}

/** One frame's grid rules for the canvas `scope` selects.
 * @param {import('../../src/model/types.js').Section} section */
export function frameCss(section, frameName, scope = '.canvas') {
  const frame = frameAt(section, effectiveFrame(section, frameName));
  const places = resolvePlaces(section, frameName);
  let next = Math.max(1, ...Object.values(places).map(({ area }) => area[2]));
  const air = rowAir(section, frameName, places);
  const rules = section.blocks.map((block, i) => {
    const place = Object.hasOwn(places, block.id) ? places[block.id] : undefined;
    const [r0, c0, r1, c1] = place?.area ?? [next, 1, ++next, frame.cols + 1];
    const item = `${scope} > :nth-child(${i + 1})`;
    const crop = figureCropStyle(place, block);
    return `${item}{grid-area:${r0}/${c0}/${r1}/${c1};z-index:${place?.z ?? 'auto'}${air(block.id)}}` +
      (crop ? `${item} > figure > img{${crop}}` : '');
  });
  return `${scope}{--agility-cols:${frame.cols}}\n${rules.join('\n')}${narrowCss(section, frameName, scope)}`;
}

/** @param {import('../../src/model/types.js').Section} section */
export function liveEmptySection(section) {
  const id = escapeHtml(section.id);
  const title = readerSectionTitle(section);
  const heading = title ? `<h1 dir="auto"${measureStyle(title, '', 'plain', 'bold')}>${escapeHtml(title)}</h1>` : '';
  return `<section data-section="${id}" id="${id}" data-live-empty>`
    + `<div data-block="live-empty">${heading}<p>${EMPTY_READER_COPY}</p></div></section>`;
}

function liveParts(section, fields, values) {
  const shown = section.blocks.map((block) => liveReaderBlock(block, fields, values));
  const anchors = new PageIds(uniqueAnchors(shown.filter(Boolean), section.id), [section.id]);
  const article = articleAttribute(section);
  const content = shown.map(b => blockHtml(b, fields, anchors, section.pageUrl, section.id, !!article));
  return { shown, article, content, empty: content.some(Boolean) ? '' : liveEmptySection(section) };
}

/**
 * @param {{ section: import('../../src/model/types.js').Section,
 *   fields?: import('../../src/model/bound-display.js').FieldTitles, values?: object }} draft
 */
export function renderLive({ section, fields, values }, frame, links) {
  const { shown, article, content, empty } = liveParts(section, fields, values);
  const title = pageTitle(shown, [section]) || undefined;
  const padding = sectionPadding(section);
  const css = LIVE_CSS + (padding ? `main[data-live] [data-section] { padding-inline: ${padding}; }` : '');
  if (empty) return assetDocument(liveSurface(empty), { css, links, title });
  // framesByText switches at 48em of page text, with a 768 px fallback.
  const layout = frame === 'compact' || frame === 'wide' ? frameCss(section, frame)
    : framesByText(frameCss(section, 'compact'), frameCss(section, 'wide'), columnLimit(section));
  const style = `${css}
.canvas { --agility-gap: ${tokenVar(section.layout.grid.gap, 'gap-m')}; }
${layout}`;
  const id = escapeHtml(section.id);
  const blocks = content.map((html) => `<div data-slot="agility-block">${html}</div>`)
    .join('\n');
  const body = `<section data-section="${id}" data-slot="agility-canvas" id="${id}" class="canvas"${article}>
${blocks}
</section>`;
  return assetDocument(liveSurface(body), { css: style, links, title });
}

/** Feed the judge and the named findings (proof-findings.js) the same measurement, with the author's decorative flags.
 * @param {Pick<import('../../src/model/types.js').Section, 'id' | 'blocks'>} section
 */
export function liveProofInput(snapshot, section) {
  const decorative = new Set(section.blocks
    .filter((block) => block.decorative === true || block.decorative === 'yes')
    .map((block) => block.id));
  const blocks = snapshot.blocks.map((block) =>
    block.kind === 'image' && block.section === section.id && decorative.has(block.id)
      ? { ...block, decorative: true } : block);
  const input = { ...snapshot, blocks };
  return { input, findings: proofFindings(input) };
}
