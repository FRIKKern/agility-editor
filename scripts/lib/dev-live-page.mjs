import { figureCropStyle, UNSHOWN } from '../../src/canvas/figure.js';
import {
  DIVIDER_STYLE, effectiveFrame, figureHtml, formHtml, proseHtml, resolvePlaces, tokenVar,
} from '../../src/canvas/grid.js';
import { actionHref } from '../../src/canvas/action.js';
import { headingStyle, leadStyle } from '../../src/canvas/lead.js';
import { FIT_WORDS } from '../../src/canvas/prose.js';
import { proofFindings } from '../../src/core/proof-findings.js';
import { cleanWords } from '../../src/model/block-words.js';
import { boundField, readerGap } from '../../src/model/bound-display.js';
import { anchorOf, uniqueAnchors } from '../../src/model/heading-anchor.js';
import {
  EMPTY_READER_COPY, actionWords, addressLinkName, firstWords, headingGapWarning, headingWords, isAction, isHeading,
  liveReaderBlock, noHeadingWarnings, printedAddress, readerSectionTitle,
} from '../../src/model/reader-words.js';
import { assetDocument, escapeHtml } from './barkui-serve.mjs';
import { framesByText } from './live-page.mjs';

export const BREAKPOINT = 768;

// The published grid keeps its lines. Margins space the blocks while empty tracks collapse.
export const LIVE_CSS = `
main[data-live] {
  --agility-unit: var(--ui-spacing, 0.25rem);
  --agility-gap-s: calc(var(--agility-unit) * 2);
  --agility-gap-m: calc(var(--agility-unit) * 4);
  --agility-gap-l: calc(var(--agility-unit) * 6);
  padding: calc(var(--agility-unit) * 3);
}
main[data-live] [data-live-empty] {
  max-inline-size: 40rem;
  margin-inline: auto;
  padding: clamp(1rem, 6vw, 4rem) var(--agility-gap-m);
  overflow-wrap: anywhere;
}
main[data-live] [data-live-empty] h1 { margin: 0 0 var(--agility-gap-s); }
main[data-live] [data-live-empty] p { margin: 0; }
main[data-live] [data-slot=agility-canvas] {
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(var(--agility-cols), minmax(0, 1fr));
  grid-auto-rows: auto;
  align-items: start;
  /* Text enlarged by a page style isn't counted by the breakpoint: the gaps then never outgrow the canvas. */
  column-gap: min(var(--agility-gap, var(--agility-gap-m)), 100% / var(--agility-cols));
  padding: var(--agility-gap-s);
  ${FIT_WORDS}
}
main[data-live] [data-slot=agility-block] {
  min-width: 0;
  padding-inline: calc(var(--agility-unit) * 3);
  overflow-wrap: anywhere;
}
main[data-live] [data-slot=agility-block]:has(> :first-child:is(hr, :not(:empty))) {
  margin-block-end: var(--agility-gap, var(--agility-gap-m));
}
main[data-live] [data-slot=agility-block] > :first-child { margin-block: 0; }
main[data-live] a:is([data-slot=agility-link], [data-slot=agility-action]) {
  display: block;
  width: fit-content;
  max-width: 100%;
}
main[data-live] a[data-slot=agility-link] { color: var(--ui-foreground); text-decoration: underline; }
main[data-live] hr { ${DIVIDER_STYLE} }
main[data-live] a[data-slot=agility-action] {
  padding: var(--agility-unit) calc(var(--agility-unit) * 2);
  background: var(--ui-primary);
  color: var(--ui-primary-foreground);
}
main[data-live] [data-slot=agility-block] img { display: block; max-width: 100%; height: auto; }
main[data-live] [role=img] { display: grid; place-items: center; aspect-ratio: 2; border: 1px dashed; }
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

/** A style attribute, none for no style. A Hero's parts take theirs from lead.js, as the canvas does.
 * @param {string} style */
const styled = (style) => style ? ` style="${style}"` : '';

/** A block readers miss leaves its grid cell empty, so its track can collapse. A heading's link target is its id
 * when it names no other heading and not the page. @param {import('../../src/model/types.js').Block | undefined} block
 * @param {ReadonlySet<string>} anchors @param {unknown} [pageUrl] */
function liveBlock(block, fields, anchors, pageUrl) {
  if (!block) return '';
  const mark = `data-block="${escapeHtml(block.id)}"`;
  if (block.type === 'divider') return `<hr ${mark}>`;
  if (isAction(block)) {
    const label = actionWords(block);
    const href = actionHref(block);
    const kind = block.type === 'link' ? 'link' : 'action';
    const name = addressLinkName(block, label, href), paper = printedAddress(label, href, pageUrl);
    const slot = `${mark} data-slot="agility-${kind}" dir="auto"${styled(leadStyle(block, !!href))}`
      + (name ? ` aria-label="${escapeHtml(name)}"` : '') + (paper ? ` data-print="${escapeHtml(paper)}"` : '');
    return href ? `<a ${slot} href="${escapeHtml(href)}">${escapeHtml(label)}</a>`
      : `<span ${slot}>${escapeHtml(label)}</span>`;
  }
  const level = headingLevel(block);
  if (level) {
    const anchor = anchorOf(block);
    const id = anchors.has(anchor) ? ` id="${escapeHtml(anchor)}"` : '';
    const words = escapeHtml(headingWords(block));
    return `<h${level} ${mark}${id} dir="auto"${styled(headingStyle(block, level))}>${words}</h${level}>`;
  }
  if (block.type === 'figure' || block.type === 'image') {
    return figureHtml(block, { mark, escape: escapeHtml });
  }
  if (block.type === 'form') {
    return formHtml(block, { mark, escape: escapeHtml, note: escapeHtml(`${block.id}-preview-note`) });
  }
  return proseHtml(block, { mark, escape: escapeHtml, fields });
}

/** @param {import('../../src/model/types.js').Block} block */
function headingLevel(block) {
  if (!isHeading(block)) return;
  const raw = typeof block.level === 'number' ? block.level : 2;
  return Math.min(6, Math.max(1, Math.round(raw)));
}

/**
 * Explain a measured heading skip when an omitted heading could have supplied the first missing level, and a page
 * whose headings readers all miss.
 * @param {{ section: import('../../src/model/types.js').Section,
 *   fields?: import('../../src/model/bound-display.js').FieldTitles }} draft
 * @param {{ id: string, kind: string, level?: number }[]} measured @param {boolean} explainSkips
 */
export function readerProofNotes({ section, fields }, measured, explainSkips) {
  const levels = new Map(measured.filter(({ kind }) => kind === 'heading').map(({ id, level }) => [id, level]));
  const headingWarnings = noHeadingWarnings(section.blocks, fields);
  let omitted = 0, videoOmitted = 0, previous = 0, missing = '';
  for (const block of section.blocks) {
    if (!liveReaderBlock(block, fields)) {
      omitted++;
      if (block.type === 'video') videoOmitted++;
      else if (explainSkips && !missing && headingLevel(block) === previous + 1
        && readerGap(block, {}, fields).message) {
        missing = boundField(block);
      }
    } else if (levels.has(block.id)) {
      const level = levels.get(block.id);
      if (missing && level > previous + 1) {
        const jump = previous ? `jump from level ${previous} to level ${level}` : `start at level ${level}`;
        headingWarnings.push(headingGapWarning(missing, fields, jump));
      }
      previous = level;
      missing = '';
    }
  }
  return { omitted, videoOmitted, headingWarnings };
}

/** @param {import('../../src/model/types.js').Section} section */
function frameCss(section, frameName) {
  const frame = section.layout.frames[effectiveFrame(section, frameName)];
  const places = resolvePlaces(section, frameName);
  let next = Math.max(1, ...Object.values(places).map(({ area }) => area[2]));
  const rules = section.blocks.map(({ id }, i) => {
    const place = Object.hasOwn(places, id) ? places[id] : undefined;
    const [r0, c0, r1, c1] = place?.area ?? [next, 1, ++next, frame.cols + 1];
    const item = `.canvas > :nth-child(${i + 1})`;
    const crop = figureCropStyle(place);
    return `${item}{grid-area:${r0}/${c0}/${r1}/${c1};z-index:${place?.z ?? 'auto'}}` +
      (crop ? `${item} > figure > img{${crop}}` : '');
  });
  return `.canvas{--agility-cols:${frame.cols}}\n${rules.join('\n')}`;
}

/** The live fallback is also the reference for measuring a canvas with no reader content.
 * @param {import('../../src/model/types.js').Section} section */
export function liveEmptySection(section) {
  const id = escapeHtml(section.id);
  const title = readerSectionTitle(section);
  const heading = title ? `<h1 dir="auto">${escapeHtml(title)}</h1>` : '';
  return `<section data-section="${id}" id="${id}" data-live-empty>`
    + `<div data-block="live-empty">${heading}<p>${EMPTY_READER_COPY}</p></div></section>`;
}

/**
 * @param {{ section: import('../../src/model/types.js').Section,
 *   fields?: import('../../src/model/bound-display.js').FieldTitles }} draft
 */
export function renderLive({ section, fields }, frame, links) {
  const shown = section.blocks.map((block) => liveReaderBlock(block, fields));
  const headings = shown.filter((block) => block && isHeading(block));
  const heading = headings.find((block) => headingLevel(block) === 1) ?? headings[0];
  const title = (heading && cleanWords(headingWords(heading))) || readerSectionTitle(section) || firstWords(shown)
    || undefined;
  const anchors = uniqueAnchors(shown.filter(Boolean), section.id);
  const content = shown.map((block) => liveBlock(block, fields, anchors, section.pageUrl));
  if (!content.some(Boolean)) {
    return assetDocument(liveSurface(liveEmptySection(section)), {
      css: LIVE_CSS, links, title,
    });
  }
  // Wide from 48em of page in the page's own text, with a 768 px fallback (framesByText): larger text, by the browser
  // or a page style, gets the narrow frame sooner, before words break in the wide frame's narrow columns.
  const layout = frame === 'compact' || frame === 'wide' ? frameCss(section, frame)
    : framesByText(frameCss(section, 'compact'), frameCss(section, 'wide'));
  const style = `${LIVE_CSS}
.canvas { --agility-gap: ${tokenVar(section.layout.grid.gap, 'gap-m')}; }
${layout}`;
  const id = escapeHtml(section.id);
  const blocks = content.map((html) => `<div data-slot="agility-block">${html}</div>`)
    .join('\n');
  const body = `<section data-section="${id}" data-slot="agility-canvas" id="${id}" class="canvas">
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
