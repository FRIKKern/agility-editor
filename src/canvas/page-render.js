// Shared reader markup (docs/PAGE-SHAPE.md).
import { fetchPage, ownItems, ownValue } from '../core/page-fetch.js';
import { readPageShape, refusalMessage } from '../core/page-shape.js';
import { cleanWords } from '../model/block-words.js';
import { anchorOf, uniqueAnchors } from '../model/heading-anchor.js';
import {
  EMPTY_READER_COPY, actionWords, addressLinkName, firstWords, headingWords, isAction, isHeading, liveReaderBlock,
  printedAddress, readerSectionTitle,
} from '../model/reader-words.js';
import { actionHref } from './action.js';
import {
  articleAttribute, effectiveFrame, figureCropStyle, figureHtml, formHtml, proseHtml, resolvePlaces, sectionPadding,
  PageIds, tokenVar,
} from './page-parts.js';
import { measureStyle } from './reader-type.js';
import { givenHeadings, headingLevel, headingStyle, leadStyle, readHeadings, setStyle } from './lead.js';
import { byText, narrowCss, PAGE, rowAir, SITE_CSS } from './page-css.js';
import { catalogHtml, usesCatalog } from './page-render-catalog.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./lead.js').Headings} Headings */
/** @typedef {import('../core/page-shape.js').PageShape} PageShape */
/**
 * What a site does with one page answer. 200: draw `html` with `css`. 404: no page has that id. 422: the answer
 * breaks the page shape, named by `findings`, and nothing is drawn. 500: the shape held but drawing it failed,
 * or `headings` can't be used.
 * @typedef {{ status: 200, findings: Finding[], id: string, rev: string, draft: boolean, title: string, css: string,
 *   html: string, readingOrder: string[] } | { status: 404 | 422 | 500 | 502, findings: Finding[] }} RenderedPage
 */

/** Text for an HTML text node or a quoted attribute value. @param {unknown} value */
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export { PageIds, headingLevel, refusalMessage };

/** Standalone already refused the address. @param {Block} block @param {string} mark */
export const imageFallback = (block, mark) => figureHtml(block, { mark, src: '', escape: escapeHtml });

/** Shared by /live and site pages. `at` is the section id or the nested block's path.
 * @param {Block | undefined} block @param {FieldTitles | undefined} fields @param {ReadonlySet<string>} anchors
 * @param {unknown} [pageUrl] @param {string | string[]} [at] @param {Headings} [set] */
export function blockHtml(block, fields, anchors, pageUrl, at = '', article = false, set = undefined) {
  if (!block) return '';
  const kid = Array.isArray(at), ids = anchors instanceof PageIds ? anchors : new PageIds(anchors);
  const mark = kid ? `data-agility-child="${escapeHtml(block.id ?? '')}"` : `data-block="${escapeHtml(block.id)}"`;
  if (block.type === 'divider') return `<hr ${mark}>`;
  if (usesCatalog(block)) return catalogHtml(block, { mark, article, pageUrl, escape: escapeHtml,
    at: kid ? at : [at, String(block.id)],
    child: (inner, place) => blockHtml(liveReaderBlock(inner, fields), fields, ids, pageUrl, place, article,
      set) });
  if (isAction(block)) {
    const label = actionWords(block), href = actionHref(block);
    const kind = block.type === 'link' ? 'link' : 'action';
    const name = addressLinkName(block, label, href), paper = printedAddress(label, href, pageUrl);
    const css = measureStyle(label, leadStyle(block, !!href), !href ? 'inline' : kind === 'link' ? 'plain' : 'padded');
    const slot = `${mark} data-slot="agility-${kind}" dir="auto"${css}`
      + (name ? ` aria-label="${escapeHtml(name)}"` : '') + (paper ? ` data-print="${escapeHtml(paper)}"` : '');
    return href ? `<a ${slot} href="${escapeHtml(href)}">${escapeHtml(label)}</a>`
      : `<span ${slot}>${escapeHtml(label)}</span>`;
  }
  const level = headingLevel(block);
  if (level) {
    const anchor = anchorOf(block);
    const id = !kid && anchors.has(anchor) ? ` id="${escapeHtml(anchor)}"` : '';
    const words = headingWords(block), css = measureStyle(words, headingStyle(block, level, set), 'plain', 'bold');
    return `<h${level} ${mark}${id} dir="auto"${css}>${escapeHtml(words)}</h${level}>`;
  }
  if (block.type === 'figure' || block.type === 'image') return figureHtml(block, { mark, escape: escapeHtml });
  if (block.type === 'form')
    return formHtml(block, { mark, escape: escapeHtml, note: escapeHtml(ids.note(block.id)) });
  return proseHtml(block, { mark, escape: escapeHtml, fields, article,
    paper: (words, href) => cleanWords(words) ? printedAddress(words, href, pageUrl) : '' });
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
  const air = rowAir(section, frameName, places);
  const rules = section.blocks.map(({ id }, i) => {
    const place = Object.hasOwn(places, id) ? places[id] : undefined;
    const [r0, c0, r1, c1] = place?.area ? place.area.map(line) : [next, 1, ++next, cols + 1];
    const item = `${scope} > :nth-child(${i + 1})`;
    const z = Number.isInteger(place?.z) ? place.z : 'auto';
    const crop = figureCropStyle(place);
    const rule = `${item}{grid-area:${r0}/${c0}/${r1}/${c1};z-index:${z}${air(id)}}`;
    return crop ? `${rule}\n${item} > figure > img{${crop}}` : rule;
  });
  return [`${scope}{--agility-cols:${cols}}`, ...rules].join('\n');
}

/** Section rules use a numeric index, never a stored id.
 * @param {Section} section @param {number} at @param {(Block | undefined)[]} shown the blocks readers see
 * @param {{ anchors: ReadonlySet<string>, fields: PageShape['fields'], frame?: unknown, set?: Headings }} page */
function sectionParts(section, at, shown, { anchors, fields, frame, set }) {
  const article = articleAttribute(section);
  const content = shown.map(b => blockHtml(b, fields, anchors, section.pageUrl, section.id, !!article, set));
  const id = escapeHtml(section.id);
  if (!content.some(Boolean)) {
    const title = readerSectionTitle(section);
    const css = measureStyle(title, setStyle(2, set), 'plain', 'bold');
    const heading = title ? `<h2 dir="auto"${css}>${escapeHtml(title)}</h2>` : '';
    return { css: '', html: `<section data-section="${id}" id="${id}" data-live-empty>`
      + `<div data-block="live-empty">${heading}<p>${EMPTY_READER_COPY}</p></div></section>` };
  }
  const scope = `${PAGE} > [data-agility-at="${at}"]`;
  const padding = sectionPadding(section);
  const gap = `${scope}{--agility-gap:${tokenVar(section.layout.grid?.gap, 'gap-m')}`
    + `${padding ? `;padding-inline:${padding}` : ''}}`;
  const pick = (/** @type {string} */ name) => frameCss(section, scope, name) + narrowCss(section, name, scope);
  const grid = frame === 'compact' || frame === 'wide' ? pick(frame)
    : byText(pick('compact'), pick('wide'), section);
  const blocks = content.map((html) => `<div data-slot="agility-block">${html}</div>`).join('\n');
  return { css: `${gap}\n${grid}`, html: `<section data-section="${id}" data-agility-at="${at}" `
    + `data-slot="agility-canvas" id="${id}"${article}>\n${blocks}\n</section>` };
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
 * in the main. Each landmark is a page element, so every rule reaches it. `headings`: the app's sizes (docs/SDK.md).
 * @param {unknown} page @param {unknown} [options] @returns {RenderedPage}
 */
export function renderPageShape(page, options) {
  if (page === null) return { status: 404, findings: [] };
  const { sizes: set, wrong } = readHeadings(givenHeadings(options));
  if (wrong) return { status: 500, findings: [{ code: 'config', ...wrong }] };
  const frame = ownValue(options, 'frame');
  const { page: read, findings } = readPageShape(page);
  if (!read) return { status: 422, findings };
  try {
    // Drawn from the read copy, sections as seam 1 v1: no getter of the caller's runs, nothing it holds changes.
    const { id, rev, draft, sections, fields, readingOrder } = read;
    const seen = sections.map((section) => section.blocks.map((block) => liveReaderBlock(block, fields, read.values)));
    const shown = seen.flat();
    // A heading's link target names one heading on the whole page and no section, so no two elements share an id.
    const anchors = new PageIds(uniqueAnchors(shown.filter(Boolean)), sections.map(s => s.id));
    for (const section of sections) anchors.delete(section.id);
    const parts = sections.map((section, at) => sectionParts(section, at, seen[at], { anchors, fields, frame, set }));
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

/**
 * Asks Barkpark for one page and draws it: what a site's page route calls. A fetch that fails is its 500 or 502,
 * else as renderPageShape. Never throws.
 * @param {import('../core/page-fetch.js').SiteConfig} config @param {string} id @returns {Promise<RenderedPage>}
 * @param {Parameters<typeof fetchPage>[2] & { frame?: string, slots?: unknown[],
 *   headings?: Headings }} [options]
 */
export async function loadPage(config, id, options) {
  const fetched = await fetchPage(config, id, options);
  return fetched.status === 200 ? renderPageShape(fetched.page, options) : fetched;
}
