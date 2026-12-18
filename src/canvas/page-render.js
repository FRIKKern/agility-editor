// A whole page as a site draws it, from the page shape (docs/PAGE-SHAPE.md): every section in page order, its blocks
// in reading order with the same markup /live draws, and a stylesheet that switches wide and compact by text width.
// Pure strings: a framework wraps `css` in its own style element and puts `html` in its body (starters/).
import { fetchPage, ownItems, ownValue } from '../core/page-fetch.js';
import { readPageShape } from '../core/page-shape.js';
import { cleanWords } from '../model/block-words.js';
import { anchorOf, uniqueAnchors } from '../model/heading-anchor.js';
import {
  EMPTY_READER_COPY, actionWords, addressLinkName, firstWords, headingWords, isAction, isHeading, liveReaderBlock,
  printedAddress, readerSectionTitle,
} from '../model/reader-words.js';
import { actionHref } from './action.js';
import { figureCropStyle } from './figure.js';
import { effectiveFrame, figureHtml, formHtml, proseHtml, resolvePlaces, sectionPadding, tokenVar } from './grid.js';
import { headingStyle, leadStyle } from './lead.js';
import { byText, PAGE, SITE_CSS } from './page-css.js';
import { CATALOG_TYPES, catalogHtml } from './page-render-catalog.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../core/page-shape.js').PageShape} PageShape */
/**
 * What a site does with one page answer. 200: draw `html` with `css`. 404: no page has that id. 422: the answer
 * breaks the page shape, named by `findings`, and nothing is drawn. 500: the shape held but drawing it failed.
 * @typedef {{ status: 200, findings: Finding[], id: string, rev: string, draft: boolean, title: string, css: string,
 *   html: string, readingOrder: string[] } | { status: 404 | 422 | 500 | 502, findings: Finding[] }} RenderedPage
 */

/** Text for an HTML text node or a quoted attribute value. @param {unknown} value */
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const styled = (/** @type {string} */ style) => style ? ` style="${style}"` : '';

/** A heading's level, 1 to 6, or undefined for a block that is no heading. @param {Block} block */
export function headingLevel(block) {
  if (!isHeading(block)) return;
  const raw = typeof block.level === 'number' ? block.level : 2;
  return Math.min(6, Math.max(1, Math.round(raw)));
}

/** One block's markup, the only copy: a site page, /live and /site (scripts/lib/) all draw blocks with it. '' for a
 * block readers miss, so its cell stays empty. A heading's link target is its id when `anchors` holds it. `at` is a
 * page block's section id, or a nested block's place (page-render-catalog.js), which is marked as a child.
 * @param {Block | undefined} block @param {FieldTitles | undefined} fields @param {ReadonlySet<string>} anchors
 * @param {unknown} [pageUrl] @param {string | string[]} [at] */
export function blockHtml(block, fields, anchors, pageUrl, at = '') {
  if (!block) return '';
  const kid = Array.isArray(at);
  const mark = kid ? `data-agility-child="${escapeHtml(block.id ?? '')}"` : `data-block="${escapeHtml(block.id)}"`;
  if (block.type === 'divider') return `<hr ${mark}>`;
  if (CATALOG_TYPES.includes(block.type)) return catalogHtml(block, { mark, escape: escapeHtml,
    at: kid ? at : [at, String(block.id)],
    child: (inner, place) => blockHtml(liveReaderBlock(inner, fields), fields, new Set(), pageUrl, place) });
  if (isAction(block)) {
    const label = actionWords(block), href = actionHref(block);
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
    return `<h${level} ${mark}${id} dir="auto"${styled(headingStyle(block, level))}>`
      + `${escapeHtml(headingWords(block))}</h${level}>`;
  }
  if (block.type === 'figure' || block.type === 'image') return figureHtml(block, { mark, escape: escapeHtml });
  if (block.type === 'form')
    return formHtml(block, { mark, escape: escapeHtml, note: escapeHtml(`${block.id}-preview-note`) });
  return proseHtml(block, { mark, escape: escapeHtml, fields });
}

/** A whole grid line, 1 or more, so nothing a page stores reaches the stylesheet but numbers. @param {unknown} n */
const line = (n) => Number.isInteger(n) && /** @type {number} */ (n) > 0 ? /** @type {number} */ (n) : 1;

/** Grid rules for one section in one frame; derived frames are derived here, as /live derives them.
 * @param {Section} section @param {string} scope @param {string} frameName */
function frameCss(section, scope, frameName) {
  const frame = section.layout.frames[effectiveFrame(section, frameName)];
  const places = resolvePlaces(section, frameName);
  const cols = line(frame?.cols);
  let next = Math.max(1, ...Object.values(places).map(({ area }) => line(area?.[2])));
  const rules = section.blocks.map(({ id }, i) => {
    const place = Object.hasOwn(places, id) ? places[id] : undefined;
    const [r0, c0, r1, c1] = place?.area ? place.area.map(line) : [next, 1, ++next, cols + 1];
    const item = `${scope} > :nth-child(${i + 1})`;
    const z = Number.isInteger(place?.z) ? place.z : 'auto';
    const crop = figureCropStyle(place);
    const rule = `${item}{grid-area:${r0}/${c0}/${r1}/${c1};z-index:${z}}`;
    return crop ? `${rule}\n${item} > figure > img{${crop}}` : rule;
  });
  return [`${scope}{--agility-cols:${cols}}`, ...rules].join('\n');
}

/** One section's markup and rules; `at` is its place on the page, so no stored id reaches the stylesheet.
 * @param {Section} section @param {number} at @param {(Block | undefined)[]} shown the blocks readers see
 * @param {{ anchors: ReadonlySet<string>, fields: PageShape['fields'], frame?: unknown }} page */
function sectionParts(section, at, shown, { anchors, fields, frame }) {
  const content = shown.map((block) => blockHtml(block, fields, anchors, section.pageUrl, section.id));
  const id = escapeHtml(section.id);
  if (!content.some(Boolean)) {
    const title = readerSectionTitle(section);
    const heading = title ? `<h2 dir="auto">${escapeHtml(title)}</h2>` : '';
    return { css: '', html: `<section data-section="${id}" id="${id}" data-live-empty>`
      + `<div data-block="live-empty">${heading}<p>${EMPTY_READER_COPY}</p></div></section>` };
  }
  const scope = `${PAGE} > [data-agility-at="${at}"]`;
  const padding = sectionPadding(section);
  const gap = `${scope}{--agility-gap:${tokenVar(section.layout.grid?.gap, 'gap-m')}`
    + `${padding ? `;padding-inline:${padding}` : ''}}`;
  const pick = (/** @type {string} */ name) => frameCss(section, scope, name);
  const grid = frame === 'compact' || frame === 'wide' ? pick(frame) : byText(pick('compact'), pick('wide'));
  const blocks = content.map((html) => `<div data-slot="agility-block">${html}</div>`).join('\n');
  return { css: `${gap}\n${grid}`, html: `<section data-section="${id}" data-agility-at="${at}" `
    + `data-slot="agility-canvas" id="${id}">\n${blocks}\n</section>` };
}

/** A page's landmarks in drawing order; a section in no other is in the main. */
const LANDMARKS = /** @type {const} */ (['header', 'main', 'footer']);
const slotOf = (/** @type {unknown} */ slot) => slot === 'header' || slot === 'footer' ? slot : 'main';

/** The page's name for a tab: its first level-1 heading, else its first heading, section title or words; /live
 * names its one section's page so too. @param {(Block | undefined)[]} shown @param {Section[]} sections */
export function pageTitle(shown, sections) {
  const headings = shown.filter((block) => block && isHeading(block));
  const heading = headings.find((block) => headingLevel(block) === 1) ?? headings[0];
  return (heading && cleanWords(headingWords(heading))) || sections.map(readerSectionTitle).find(Boolean)
    || firstWords(shown) || '';
}

/**
 * Draws one PAGE_QUERY answer, or says why not. Never throws and never draws a value that breaks the shape: null is
 * a 404, a broken shape a 422 with its findings. `frame` 'wide' or 'compact' draws one frame at every width;
 * anything else draws both, switched by text width. `slots` names each section's landmark by its place: 'header'
 * and 'footer' sections are drawn in a header and a footer around the main (a site's global sections), any other
 * in the main. Each landmark is a page element, so every rule reaches it.
 * @param {unknown} page @param {unknown} [options] @returns {RenderedPage}
 */
export function renderPageShape(page, options) {
  if (page === null) return { status: 404, findings: [] };
  const frame = ownValue(options, 'frame');
  const { page: read, findings } = readPageShape(page);
  if (!read) return { status: 422, findings };
  try {
    // Drawn from the read copy, sections as seam 1 v1: no getter of the caller's runs, nothing it holds changes.
    const { id, rev, draft, sections, fields, readingOrder } = read;
    const seen = sections.map((section) => section.blocks.map((block) => liveReaderBlock(block, fields)));
    const shown = seen.flat();
    // A heading's link target names one heading on the whole page and no section, so no two elements share an id.
    const anchors = new Set(uniqueAnchors(shown.filter(Boolean)));
    for (const section of sections) anchors.delete(section.id);
    const parts = sections.map((section, at) => sectionParts(section, at, seen[at], { anchors, fields, frame }));
    const placed = ownItems(options, 'slots', parts.length).map(slotOf);
    const mark = `data-agility-page="${escapeHtml(id)}"`;
    const html = LANDMARKS.map((slot) => {
      const drawn = parts.filter((_, at) => placed[at] === slot).map((part) => part.html).join('\n');
      if (slot !== 'main') return drawn && `<${slot} ${mark} data-agility-part="${slot}">\n${drawn}\n</${slot}>`;
      const body = drawn
        || `<section data-live-empty><div data-block="live-empty"><p>${EMPTY_READER_COPY}</p></div></section>`;
      return `<main ${mark}${draft ? ' data-draft' : ''}>\n${body}\n</main>`;
    }).filter(Boolean).join('\n');
    // A style element ends at the first `</`: escaped, no stylesheet can close it, whatever it holds.
    const css = [SITE_CSS, ...parts.map((part) => part.css).filter(Boolean)].join('\n').replace(/</g, '\\3c ');
    return { status: 200, findings: [], id, rev, draft, title: pageTitle(shown, sections), css, html, readingOrder };
  } catch {
    return { status: 500, findings: [{ code: 'render', path: '', message: 'the page could not be drawn' }] };
  }
}

/** One line naming why a page (or a site) was not drawn, for the error a framework raises at build or request time.
 * @param {{ status: number, findings: Finding[] }} result @param {'page' | 'site'} [what] */
export function refusalMessage({ status, findings }, what = 'page') {
  const said = findings.map(({ path, message }) => `${path || 'the top'}: ${message.replace(/\.$/, '')}`)
    .join('; ');
  return `Agility ${what} not drawn (${status})${said ? `: ${said}` : ''}.`;
}

/**
 * Asks Barkpark for one page and draws it: what a site's page route calls. A fetch that fails is its 500 or 502,
 * else as renderPageShape. Never throws.
 * @param {import('../core/page-fetch.js').SiteConfig} config @param {string} id @returns {Promise<RenderedPage>}
 * @param {Parameters<typeof fetchPage>[2] & { frame?: string, slots?: unknown[] }} [options]
 */
export async function loadPage(config, id, options) {
  const fetched = await fetchPage(config, id, options);
  return fetched.status === 200 ? renderPageShape(fetched.page, options) : fetched;
}
